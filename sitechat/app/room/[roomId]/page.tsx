/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/set-state-in-effect */
"use client";
import { useUsername } from "@/hooks/useUsername";
import { client } from "@/lib/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// from package date-funs
import {format} from "date-fns";
import { useRealtime } from "@/lib/realtime-client";
import { toast } from "sonner";

const formatTimeRemaing = (seconds: number) => {
        const min = Math.floor(seconds/60)
        const sec = seconds % 60
        return `${min}:${sec.toString().padStart(2, "0")}`
    }

const Page = () => {
    const params = useParams()
    const roomId = params.roomId as string

    const router = useRouter()
    const { username } = useUsername()
    const [inputVal, setInput] = useState("")
    const inputRef = useRef<HTMLInputElement>(null)

    const [copyStatus, setCopyStatus] = useState("Share Link")
    const [timeRemaining, setTimeRemaining] = useState<number | null>(null)
    // This will help to get the current location of new message.
    const messageEndRef = useRef<HTMLDivElement>(null);

    // Typing indicator states
    const [isOtherUserTyping, setIsOtherUserTyping] = useState(false);
    const [typingUser, setTypingUser] = useState("");
    const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const isCurrentlyTyping = useRef(false);

    // Read receipt states
    const [otherUserReadAt, setOtherUserReadAt] = useState<number>(0);

    //toast success message
    const hasShownJoinToast = useRef(false);

    useEffect(() => {
        if (hasShownJoinToast.current) return;
        hasShownJoinToast.current = true;

        toast.success("Connected to secure room", {
        description: "Messages will self-destruct after timer ends",
        });
    }, []);


    // For Post: Sending Message
    const {mutate: sendMessage, isPending } = useMutation({
        mutationFn: async ({text}: {text: string}) => {
           const res = await client.api.messages.post(
            {
                sender: username, 
                text
           }, {
                query: {roomId}
            },
        );
         // 1. If an error exists, extract the text immediately or safely fallback
        if (res.error) {
            // Eden Treaty puts your custom returned dictionary inside res.error.value
            const backendErrorData = res.error?.value as any;
            
            // Extract your string: "Too many messages. Please wait before sending again."
            const errorMessageString = backendErrorData?.error || res.error || "Too many requests";
            
            // Throw a standard JavaScript Error instance wrapping that specific string!
            throw new Error(errorMessageString);
        }


        },

        onSuccess: (data) => {
            // Since we throw errors in mutationFn, onSuccess only handles clean 200 OK responses
            setInput("");
        },
        // 1. Check if the error returned from Elysia backend contains the rate limit string
        // (Elysia typically structures it under error.value or error.value.error)

        onError: (error : any) => {
            
            console.error("Failed to send message:", error);
            // Safety check in case something completely empty or null is caught
            if (!error) {
                toast.error("Something went wrong, but no server error data was received.");
                return;
            }
            
            toast.error(error?.message || "Something went wrong!")

        },
    });

    // This is the function that calls the above sendMessage function
    const handleSendMessage = () => {
        const text = inputVal.trim();

        // if the input is not a text and is in isPending state then it well not send post request.
        if (!text || isPending) return;

        sendMessage({text});
        inputRef.current?.focus();
    }


    // For Get: Fetching Message also looking stale data.
    const {data: messages, refetch} = useQuery({
        queryKey: ["messages", roomId],  //whenever there is change in roomId refetch data.
        queryFn: async () => {
            const res = await client.api.messages.get(
                {query :{ roomId}})
            return res.data
        }
    })

    // For Get: Fetching the TTL of the chat.
    const {data: ttlData} = useQuery({
        queryKey: ["ttl", roomId],
        queryFn: async () => {
            const res = await client.api.room.ttl.get({query: {roomId}})
            
            return res.data
        }
    })

    // For Post: Sending user is typing

    const { mutate: sendTyping } = useMutation({
    mutationFn: async ({ typing }: { typing: boolean }) => {
        const res = await client.api.messages.typing.post(
            { typing, sender: username },
            {
                query: { roomId },
            }
        );

        if (res.error) {
            throw new Error("Failed to update typing status");
        }

        return res.data;
    },
});

// For Typing indicator.
    const handleTyping = (value: string) => {
        setInput(value);

         // If the input becomes empty, tell the other user immediately and reset the flag
        if (!value.trim()) {
            if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
            isCurrentlyTyping.current = false
            sendTyping({typing: false});
            return;
        }

        // Tell the other user that we are typing ONLY if we haven't already sent a "true" event
        if (!isCurrentlyTyping.current) {
            isCurrentlyTyping.current = true;
            sendTyping({ typing: true });
        }


        // Reset the timer every time the user types
        if (typingTimeoutRef.current) {
            clearTimeout(typingTimeoutRef.current)
        }

        // If no new character is typed for 1.5 seconds,
    // tell the other user that typing has stopped.
        typingTimeoutRef.current = setTimeout(() => {
            isCurrentlyTyping.current = false;
            sendTyping({typing: false});
        }, 1500);
    }

    useEffect(() => {
    return () => {
        if (typingTimeoutRef.current) {
            clearTimeout(typingTimeoutRef.current);
        }
    };
}, []);


    useEffect(() => {
        if (ttlData?.ttl === undefined) return;

        if (ttlData.ttl <= 0) {
            setTimeRemaining(0);
            router.push('/?destroyed=true');
            return;
        }

        // Set the exact expiration time in milliseconds
        const expiresAt = Date.now() + ttlData.ttl * 1000;

        const updateRemaining = () => {
            const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
            setTimeRemaining(remaining);
            if (remaining === 0) {
                router.push('/?destroyed=true');
            }
        }; 

        // Run immediately so there's no 1 second delay on mount/ refetch
        updateRemaining();

        const interval = setInterval(updateRemaining, 1000);

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                updateRemaining();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('focus', updateRemaining);

        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('focus', updateRemaining);
        }
    }, [ttlData, router]);

    const copyLink = () => {
        const shareUrl = `${window.location.origin}/join/${roomId}`
        navigator.clipboard.writeText(shareUrl)

        setCopyStatus("Copied")

        setTimeout(()=> {
            setCopyStatus("Share Link")
        }, 5000 )
    }

    // Now to get the realtime messages from message of redis we use useRealtime.

    useRealtime({
        channels:[roomId],
        events: ["chat.message", "chat.destroy", "chat.typing", "chat.read"],
        onData: ({event, data}) => {
            if(event === "chat.message") {
                // refetch is from tanstack useQuery and got it from messages func.
                refetch()
            }

            if (event === "chat.destroy") {
                // If ttl is 0 then push them to home page.
                router.push('/?destroyed=true')
            }

            if (event === "chat.typing"){
                // console.log("Realtime event:", event, data);

                if (data.sender === username) return;
                // we do not make typing for current user.

                setTypingUser(data.sender);
                setIsOtherUserTyping(data.typing);
            }

            if (event === "chat.read" && data.reader !== username) {
                setOtherUserReadAt((prev) => Math.max(prev, data.readAt));
            }
        }
    })

    // Notify the other user when you view their new messages.

    useEffect(() => {
        const list = messages?.messages ?? [];
        if (list.length === 0 || !username) return;

        const lastMessage = list[list.length - 1];
        const isFromOtherUser = lastMessage.sender !== username;

        const markRead = () => {
            if (document.visibilityState === "visible" && isFromOtherUser) {
                client.api.messages.read.post(
                    { sender: username },
                    { query: { roomId } }
                );
            }
        };

        markRead();
        window.addEventListener("focus", markRead);
        document.addEventListener("visibilitychange", markRead);

        return () => {
            window.removeEventListener("focus", markRead);
            document.removeEventListener("visibilitychange", markRead);
        };
    }, [messages?.messages, username, roomId]); // <-- Changed from messages?.messages.length to messages?.messages


    useEffect(() => {
        messageEndRef.current?.scrollIntoView({
            behavior: "smooth",
        });
    }, [messages])

    // POST: For deleting the Chat.
    const {mutate: destroyRoom} = useMutation({
        mutationFn: async () => {
            await client.api.room.delete(null, {
                query: {roomId}
            })
        }
    })

    // Helper to toggle @ai prefix in your input
    const isAiPrompt = inputVal.trim().toLowerCase().startsWith("@ai");

    const toggleAiPrefix = () => {
        if (isAiPrompt) {
            setInput(inputVal.replace(/^@ai\s*/i, ""));
        } else {
            setInput(`@ai ${inputVal}`);
        }
        inputRef.current?.focus();
    };


    return (
    <main className="flex flex-col h-screen max-h-screen overflow-hidden">
        <header className="sticky top-0 z-20 border-b border-zinc-800/90 bg-zinc-950/85 backdrop-blur-md px-3 py-3 sm:px-5 sm:py-3.5">
  <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 sm:gap-4">
    
    {/* LEFT: Larger Custom SiteChat SVG Logo + Room Pill */}
    <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
      {/* Custom Brand Logo Mark */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-linear-to-br from-emerald-500/20 to-zinc-900 text-emerald-400 shadow-sm">
          {/* Custom Encrypted Chat Bubble + Spark SVG */}
          <svg
            className="h-4 w-4 sm:h-5 sm:w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
            <path d="M12 8v4" />
            <path d="M12 16h.01" />
          </svg>
        </div>

        {/* Brand Wordmark (Visible on sm+ screens, larger on desktop) */}
        <span className="hidden sm:inline font-mono text-base lg:text-lg font-bold tracking-tight text-zinc-100">
          site<span className="text-emerald-400">chat</span>
        </span>
      </div>

      <span className="hidden sm:inline text-zinc-800">/</span>

      {/* Compact Room ID + Copy Pill */}
      <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 min-w-0">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
        <span className="font-mono text-xs sm:text-[13px] text-zinc-300 truncate max-w-19.5 xs:max-w-[110px] sm:max-w-40 md:max-w-52.5">
          {roomId}
        </span>
        <button
          type="button"
          onClick={copyLink}
          className="ml-1 rounded bg-zinc-800 hover:bg-zinc-700 px-2 py-0.5 font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-emerald-400 transition-colors cursor-pointer shrink-0"
        >
          {copyStatus === "Copied" ? "COPIED" : "INVITE"}
        </button>
      </div>
    </div>

    {/* RIGHT: Self-Destruct Countdown Pill + Destroy Action */}
    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
      {/* Timer Pill */}
      <div
        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs sm:text-[13px] font-bold transition-colors ${
          timeRemaining !== null && timeRemaining < 60
            ? "border-red-500/30 bg-red-950/30 text-red-400 animate-pulse"
            : "border-zinc-800 bg-zinc-900/70 text-amber-400"
        }`}
        title="Time remaining before automatic room wipe"
      >
        <span className="text-[11px] sm:text-xs">⏱</span>
        <span>
          {typeof timeRemaining === "number"
            ? formatTimeRemaing(timeRemaining)
            : "--:--"}
        </span>
      </div>

      {/* Destroy Button (Icon on mobile, full label on desktop) */}
      <button
        type="button"
        onClick={() => destroyRoom()}
        className="group flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-950/20 hover:bg-red-600 hover:border-red-500 px-2.5 sm:px-3.5 py-1.5 font-mono text-xs font-bold text-red-400 hover:text-white transition-all cursor-pointer disabled:opacity-50"
      >
        <svg
          className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 transition-transform group-hover:scale-110"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 6h18" />
          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
        </svg>
        <span className="hidden md:inline">DESTROY</span>
      </button>
    </div>

  </div>
</header>

        
{/* All the messages will be shown here. */}
<div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 sitechat-scrollbar">
    {messages?.messages.length === 0 && (
        <div className="flex min-h-full flex-col items-center justify-center py-2">
            <div className="w-full max-w-md space-y-3 sm:space-y-4">
                
                {/* 1. Invite Link Card */}
                <div className="border border-zinc-700 bg-zinc-900/40 p-4 sm:p-5 rounded-lg text-center space-y-2.5 sm:space-y-3">
                    <div className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs uppercase tracking-wider font-semibold">
  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
  <span className="text-emerald-400">Room Ready</span>
  <span className="text-zinc-600">•</span>
  <span className="text-amber-400">Waiting for Peer</span>
</div>
<p className="text-zinc-400 text-xs leading-relaxed">
  Share this private link to invite one person. All messages self-destruct when the timer hits zero.
</p>

                    {/* Invite Link Box (Points to /join/[roomId]!) */}
                    <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 p-1.5 sm:p-2 rounded">
                        <span className="text-[11px] sm:text-xs text-zinc-400 font-mono truncate flex-1 select-all pl-1">
                            {typeof window !== "undefined"
                                ? `${window.location.origin}/join/${roomId}`
                                : `/join/${roomId}`}
                        </span>
                        <button
                            type="button"
                            onClick={copyLink}
                            className="text-[11px] sm:text-xs bg-green-600 hover:bg-green-500 active:scale-[0.98] text-white font-bold px-3 py-2 sm:py-1.5 rounded transition-all shrink-0 cursor-pointer"
                        >
                            {copyStatus === "Copied" ? "COPIED!" : "COPY LINK"}
                        </button>
                    </div>
                </div>

                {/* 2. Shared AI Hint Card */}
                <div className="border border-zinc-700 bg-zinc-900/40 p-4 sm:p-5 rounded-lg text-center space-y-2.5 sm:space-y-3">
                    <p className="text-[11px] sm:text-xs uppercase tracking-wider font-semibold">
                    <span className="text-emerald-400">Ephemeral Room Active</span>
                    <span className="text-zinc-600 mx-1.5">•</span>
                    <span className="text-purple-400">Shared AI Enabled</span>
                    </p>

                    <p className="text-zinc-500 text-xs leading-relaxed">
                        Start any message with{" "}
                        <span className="text-purple-400 font-semibold">@ai</span> to ask Gemini together.
                    </p>
                    <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-2 pt-1">
                        {[
                            "@ai Give us an icebreaker question",
                            "@ai Explain how this ephemeral chat works",
                        ].map((sample) => (
                            <button
                                key={sample}
                                type="button"
                                onClick={() => {
                                    setInput(sample);
                                    inputRef.current?.focus();
                                }}
                                className="w-full sm:w-auto text-[11px] border border-purple-500/30 bg-purple-950/20 text-purple-300 px-3 py-2 sm:py-1.5 rounded hover:bg-purple-900/30 active:scale-[0.99] transition cursor-pointer text-center"
                            >
                                ✨ {sample}
                            </button>
                        ))}
                    </div>
                </div>

            </div>
        </div>
    )}

{/* all the messages shown here */}
{messages?.messages.map((msg) => {
    const isOwnMessage = msg.sender === username;
    const isAiMessage = msg.sender === "AI Assistant";
    const isRead = isOwnMessage && otherUserReadAt > 0 && msg.timeStamp <= otherUserReadAt + 2000;

    return (
        <div
            key={msg.id}
            className={`flex ${isOwnMessage ? "justify-end" : "justify-start"}`}
        >
            <div
                className={`max-w-[75%] flex flex-col ${
                    isOwnMessage ? "items-end" : "items-start"
                }`}
            >
                {/* Sender */}
                {!isOwnMessage && (
                    <span
                        className={`text-xs mb-1 px-2 flex items-center gap-1 ${
                            isAiMessage ? "text-purple-400 font-semibold" : "text-blue-400"
                        }`}
                    >
                        {isAiMessage ? "✨ AI Assistant" : msg.sender}
                    </span>
                )}

                {/* Message bubble */}
                <div
                    className={`px-4 py-2 rounded-2xl ${
                        isOwnMessage
                            ? "bg-green-600 text-white rounded-br-sm"
                            : isAiMessage
                            ? "bg-purple-950/30 border border-purple-500/40 text-zinc-100 rounded-bl-sm"
                            : "bg-zinc-800 text-zinc-200 rounded-bl-sm"
                    }`}
                >
                    <p className="text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">
                        {msg.text}
                    </p>

                    <div className="flex items-center justify-end gap-1 mt-1">
                        <span
                            className={`block text-[8px] mt-1 text-right ${
                                isOwnMessage
                                    ? "text-green-200"
                                    : isAiMessage
                                    ? "text-purple-300/70"
                                    : "text-zinc-500"
                            }`}
                        >
                            {format(msg.timeStamp, "HH:mm")}
                        </span>

                        {isOwnMessage && (
                            <span
                                title={isRead ? "Read" : "Sent"}
                                className={`text-[10px] font-bold tracking-tighter ${
                                    isRead ? "text-sky-300" : "text-green-200/70"
                                }`}
                            >
                                {isRead ? "✓✓" : "✓"}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
})}

{isOtherUserTyping && (
    <div className="flex items-center gap-2 text-xs text-zinc-500">
        <div className="flex items-center gap-1">
            <span
                className={`w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:-0.3s] ${
                    typingUser === "AI Assistant" ? "bg-purple-400" : "bg-zinc-500"
                }`}
            />
            <span
                className={`w-1.5 h-1.5 rounded-full animate-bounce [animation-delay:-0.15s] ${
                    typingUser === "AI Assistant" ? "bg-purple-400" : "bg-zinc-500"
                }`}
            />
            <span
                className={`w-1.5 h-1.5 rounded-full animate-bounce ${
                    typingUser === "AI Assistant" ? "bg-purple-400" : "bg-zinc-500"
                }`}
            />
        </div>

        <span className={typingUser === "AI Assistant" ? "text-purple-400" : ""}>
            {typingUser === "AI Assistant" ? "✨ AI Assistant is thinking..." : `${typingUser} is typing...`}
        </span>
    </div>
)}

<div ref={messageEndRef} />
</div>
{/* Chat Input Footer */}
<div className="border-t border-zinc-800/90 bg-zinc-950/85 backdrop-blur-md p-3 sm:p-4">
  <div className="mx-auto flex max-w-5xl items-center gap-2 sm:gap-3">
    <div className="relative flex-1 flex items-center">
      {/* Terminal Prompt Indicator */}
      <span
        className={`absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold animate-pulse ${
          isAiPrompt ? "text-purple-400" : "text-emerald-400"
        }`}
      >
        &gt;
      </span>

      {/* Quick @ai toggle button inside the input */}
      <button
        type="button"
        onClick={toggleAiPrefix}
        title="Toggle @ai assistant prompt"
        className={`absolute left-7 top-1/2 -translate-y-1/2 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold border transition-all cursor-pointer ${
          isAiPrompt
            ? "bg-purple-500/20 border-purple-500/60 text-purple-300 shadow-sm shadow-purple-950/50"
            : "bg-zinc-900 border-zinc-700/80 text-zinc-400 hover:text-purple-300 hover:border-purple-500/50"
        }`}
      >
        @ai
      </button>

      <input
        ref={inputRef}
        type="text"
        autoFocus
        className={`w-full min-h-11.5 rounded-xl bg-zinc-900/70 border focus:outline-none transition-all font-mono text-zinc-100 placeholder:text-zinc-600 py-2.5 pl-19 pr-3.5 text-sm ${
          isAiPrompt
            ? "border-purple-500/60 focus:border-purple-400 bg-purple-950/10"
            : "border-zinc-800 focus:border-emerald-500/50"
        }`}
        value={inputVal}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            handleSendMessage();
          }
        }}
        placeholder={
          isAiPrompt
            ? "Ask Gemini AI anything about this chat..."
            : "Message or tap @ai..."
        }
        onChange={(e) => handleTyping(e.target.value)}
      />
    </div>

    {/* Send / Ask AI Action Button */}
    <button
      type="button"
      onClick={() => handleSendMessage()}
      disabled={!inputVal.trim() || isPending}
      className={`min-h-11.5 rounded-xl px-4 sm:px-6 font-mono text-xs sm:text-sm font-bold tracking-wide transition-all shrink-0 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
        isAiPrompt
          ? "bg-purple-600 text-white hover:bg-purple-500 shadow-lg shadow-purple-950/40"
          : inputVal.trim()
          ? "bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-950/40"
          : "bg-zinc-900 border border-zinc-800 text-zinc-500"
      }`}
    >
      {isAiPrompt ? "ASK AI" : "SEND"}
    </button>
  </div>
</div>

    </main>
    )
}

export default Page;