// to create a join room page
"use client"
import {useState, use} from "react"
import { useUsername } from "@/hooks/useUsername"


interface JoinRoomProps {
    params: Promise<{roomId : string}>
}
export default function JoinRoomPage({params} : JoinRoomProps){
    
    const {roomId} = use(params)
    const {username} = useUsername();

    const [isJoining, setIsJoining] = useState(false);

    const handleJoin = () => {
        if(!username || isJoining) return

        setIsJoining(true)
        window.location.assign(`/room/${roomId}`)
    }

   return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 bg-zinc-950 text-zinc-50">
      <div className="w-full max-w-md space-y-6 sm:space-y-8">
        {/* Header */}
        <div className="text-center space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-green-500">
            {">"}private chat
          </h1>
          <p className="text-zinc-500 text-xs sm:text-sm">
            A private self-destructing chat room.
          </p>
        </div>

        {/* Invite Card */}
        <div className="border border-zinc-800 bg-zinc-900/50 p-5 sm:p-6 backdrop-blur-md rounded-lg space-y-5">
          {/* Room ID Display */}
          <div className="border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 rounded">
            <p className="text-[10px] uppercase font-semibold text-zinc-500">
              Invited to Room
            </p>
            <p className="text-xs sm:text-sm font-mono text-zinc-300 truncate mt-0.5">
              {roomId}
            </p>
          </div>

          {/* Identity Preview */}
          <div className="space-y-2">
            <label className="flex items-center text-zinc-500 text-xs uppercase font-semibold">
              Your Identity
            </label>
            <div className="bg-zinc-950 border border-zinc-800 p-3 text-xs sm:text-sm text-zinc-400 font-mono rounded truncate">
              {username || "Generating identity..."}
            </div>
          </div>

          {/* Join Button */}
          <button
            onClick={handleJoin}
            disabled={!username || isJoining}
            className="
              w-full min-h-12
              bg-linear-to-r from-blue-600 via-violet-600 to-purple-600
              text-white font-bold text-sm
              rounded-lg
              shadow-lg shadow-violet-500/20
              hover:shadow-violet-500/40
              hover:brightness-110
              hover:scale-[1.02]
              active:scale-[0.98]
              transition-all duration-300
              cursor-pointer
              disabled:opacity-50 disabled:cursor-not-allowed
            "
          >
            {isJoining ? "ENTERING ROOM..." : "JOIN SECURE ROOM"}
          </button>

          <p className="text-center text-[11px] text-zinc-500 leading-relaxed">
            Max 2 participants. All messages self-destruct automatically.
          </p>
        </div>
      </div>
    </main>
  )
}