"use client";

import { useState, Suspense,  useTransition, useEffect} from "react";
import { useMutation } from "@tanstack/react-query";
import { client } from "@/lib/client";
import { useRouter } from "next/navigation";
import { useUsername } from "@/hooks/useUsername";
import { toast } from "sonner";
function LobbyContent() {
  const { username } = useUsername();
  const router = useRouter();

  const [roomInput, setRoomInput] = useState("");
  const [isJoining, startJoinTransition] = useTransition();

  //1. This preloads the chat room's React/TanStack Query code on mobile while the user reads the home page, making the transition after createRoom finish much faster with zero backend cost.
  useEffect(() => {
    router.prefetch("/room/warmup");
  }, [router]);

  //1. When sitechat-ai.vercel.app hasn't been visited for a few minutes, Vercel spins down the /api/room/create serverless function (and Upstash's free tier wakes up its HTTP connection). On a mobile cellular/Wi-Fi connection, that first POST request can take 5–10+ seconds or occasionally drop on the first handshake.

  //Never let createRoom hang forever if a mobile connection drops during a cold start—abort after 8 seconds and let the user tap retry cleanly:
  
  // 1. Create a new room
  const { mutate: createRoom, isPending: isCreating } = useMutation({
  mutationFn: async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000)

    try {
      const res = await client.api.room.create.post(undefined, {
        fetch: {signal: controller.signal},
      });
      
      if (res.status === 200 && res.data?.roomId) {
        return res.data.roomId;
      }
      throw new Error("Failed to create room");
    } finally{
      clearTimeout(timeoutId);
      }
    },
    onSuccess: (roomId) => {
      router.push(`/room/${roomId}`);
    },
    onError: (err) => {
      toast.error(err?.name === "AbortError"
        ? "Server is waking up—please tap Create Room again."
        : "Failed to initialize room. Please try again.");
    },
  });


  // 2. Join an existing room (handles raw Room ID, /join/ URL, or /room/ URL)
  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = roomInput.trim();
    if (!trimmed) return;

    const urlMatch = trimmed.match(/\/(?:join|room)\/([^/?#]+)/);
    const targetRoomId = urlMatch ? urlMatch[1] : trimmed;

    startJoinTransition(() => {
      router.push(`/room/${targetRoomId}`);
    });
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 bg-zinc-950 text-zinc-50 selection:bg-green-500/30">
      <div className="w-full max-w-md space-y-6">
        {/* Header / Brand Identity */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[11px] font-mono text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            EPHEMERAL • ZERO-TRACE • AI-ENABLED
          </div>

          {/* Custom Logo Matching Chat Header */}
          <div className="flex items-center justify-center gap-3">
            <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border border-emerald-500/30 bg-linear-to-br from-emerald-500/20 to-zinc-900 text-emerald-400 shadow-lg shadow-emerald-950/30">
              <svg
                className="h-5 w-5 sm:h-6 sm:w-6"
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
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-100 font-mono">
              site<span className="text-emerald-400">chat</span>
            </h1>
          </div>

          <p className="text-zinc-400 text-xs sm:text-sm leading-relaxed">
            Spin up an encrypted, 10-minute disposable chat room in one click.
            Invite one peer, collaborate with{" "}
            <span className="text-purple-400 font-mono font-semibold">@ai</span>{" "}
            in real time, and wipe every trace automatically when done.
          </p>
        </div>

        {/* Main Card */}
        <div className="border border-zinc-800 bg-zinc-900/60 p-5 sm:p-6 backdrop-blur-md rounded-xl shadow-2xl space-y-6">
          {/* Identity Box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-zinc-400 text-xs uppercase tracking-wider font-semibold">
                Assigned Alias
              </label>
              <span className="text-[11px] text-zinc-600 font-mono">
                Session Local
              </span>
            </div>
            <div className="bg-zinc-950 border border-zinc-800/90 px-3.5 py-2.5 text-sm text-emerald-400 font-mono rounded-lg truncate">
              {username || "Generating alias..."}
            </div>
          </div>

          {/* Primary Action: Create Room */}
          <button
            onClick={() => createRoom()}
            disabled={isCreating || isJoining}
            className="w-full min-h-12 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white p-3 text-sm font-bold tracking-wide transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-lg shadow-emerald-950/50"
          >
            {isCreating ? "INITIALIZING ROOM..." : "+ CREATE NEW ROOM"}
          </button>

          {/* Divider */}
          <div className="relative flex items-center gap-3">
            <div className="flex-1 h-px bg-zinc-800" />
            <span className="text-zinc-500 text-[11px] font-mono uppercase">
              or join existing
            </span>
            <div className="flex-1 h-px bg-zinc-800" />
          </div>

          {/* Secondary Action: Join Room Form */}
          <form onSubmit={handleJoinRoom} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="room-id-input"
                className="text-zinc-400 text-xs uppercase tracking-wider font-semibold block"
              >
                Room ID or Invite Link
              </label>
              <input
                id="room-id-input"
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                placeholder="Paste Room ID or /join/ link..."
                disabled={isCreating || isJoining}
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-emerald-500/60 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 font-mono rounded-lg outline-none transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={!roomInput.trim() || isCreating || isJoining}
              className="w-full min-h-11.5 bg-zinc-800 hover:bg-zinc-700 active:scale-[0.99] text-zinc-100 p-3 text-sm font-bold tracking-wide transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed rounded-lg border border-zinc-700/50"
            >
              {isJoining ? "CONNECTING..." : "JOIN ROOM →"}
            </button>
          </form>
        </div>

        {/* Minimal Developer & Site Footer */}
        <footer className="pt-1 text-center space-y-2 font-mono">
          <p className="text-[11px] text-zinc-600">
            Max 2 participants • Auto-wiped from Redis upon expiry
          </p>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
            <span>
              Built by{" "}
              <a
                href="https://anishjaiswal-portfolio.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-300 hover:text-emerald-400 underline underline-offset-4 transition-colors"
              >
                Anish Jaiswal
              </a>
            </span>
            <span className="text-zinc-700">•</span>
            <a
              href="https://github.com/anish1A1"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-emerald-400 transition-colors"
            >
              GitHub
            </a>
            <span className="text-zinc-700">•</span>
            <a
              href="https://www.linkedin.com/in/anish-jaiswal-se/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-emerald-400 transition-colors"
            >
              LinkedIn
            </a>
          </div>
        </footer>
      </div>
    </main>
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-zinc-950 text-zinc-500 font-mono text-sm">
          Loading lobby...
        </main>
      }
    >
      <LobbyContent />
    </Suspense>
  );
}
