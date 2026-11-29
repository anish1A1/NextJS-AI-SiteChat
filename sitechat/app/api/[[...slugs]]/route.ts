/* eslint-disable @typescript-eslint/no-explicit-any */
import { redis } from '@/lib/redis'
import { Elysia } from 'elysia'
import { nanoid } from 'nanoid'
import { authMiddleware } from './auth'
import { z} from "zod"
import { Message, realtime } from '@/lib/realtime'
import { senderRateLimit } from '@/lib/rate-limit'


import {GoogleGenAI} from "@google/genai";
//This file intercepts all network requests sent to /api/* and hands them over to Elysia to process.

const ROOM_TTL_SECONDS = 60 * 10
// Time To Live (TTL) and it is 60 * 10 = 600 seconds


// Initialize outside the handler so it's reused across requests
const ai = new GoogleGenAI({apiKey: process.env.GEMINI_API_KEY})


// For creating a room.
const room = new Elysia({prefix: '/room'})
    .post("/create", async () => {
        // we we add url we also add that url + Http method when using it. ie. create.post()
        
        const roomId = nanoid()

        // Used pipeline for optimization.
        
        const pipeline = redis.pipeline();
        pipeline.hset(`meta:${roomId}`, {
            connected: [],  
            //users who will be connected to chat room, two users.
            createdAt: Date.now(),
        })

        // auto delete after time expires of the room
        pipeline.expire(`meta:${roomId}`,ROOM_TTL_SECONDS)

        await pipeline.exec()
        console.log("CREATED A NEW ROOM!")
        return {
            roomId ,
            success : true}
    })
    // We should not give ttl to un connected user so used authMiddleware.
    .use(authMiddleware)
    .get('/ttl', async ({auth}) => {
        const ttl = await redis.ttl(`meta:${auth.roomId}`)
        return { ttl: ttl > 0 ? ttl : 0}
        // ensured it is a valid integer to provide in frontend.

    }, {
        // since we used authMiddleware
        query: z.object({roomId: z.string()})
    })

    .delete("/", async ({auth}) => {
        
        // make the channel's event chat.destroy: isDestroyed = true.
        await realtime.channel(auth.roomId).emit("chat.destroy", {isDestroyed: true})

        await Promise.all([
            redis.del(auth.roomId),
            redis.del(`meta:${auth.roomId}`),
            redis.del(`messages:${auth.roomId}`)
        ])
    }, {
        query: z.object({roomId: z.string()})
    })

    // Elysia gives you:
// ├── body    ← frontend request body
// ├── query   ← frontend URL query
// ├── auth    ← our auth middleware
// ├── set     ← Elysia response controls
// └── ...

const message = new Elysia({prefix: '/messages'})
    .use(authMiddleware)   //ensures there is user and returns roomId, token and connected:lists

    .post("/", async ({body, auth, set}) => {

        // We expect body from our client page.
        // And auth from our authMiddleware.
        // Also know we need to provide roomId to our Authmiddleware too with the help of query.

        // Elysia provides body, query, params, set etc.
        try{


        const {sender, text} = body

        const {roomId} = auth

        const roomExists = await redis.exists(`meta:${roomId}`)

        if (!roomExists) {
            throw new Error("Room does not exist")
        }

        
        // Added Rate limit message per sender
        const senderAndRoomLimitKey = `Limit:${auth.token}:${roomId}`
        const {success, remaining, reset} = await senderRateLimit.limit(senderAndRoomLimitKey);

        if (!success) {
            set.status = 429   //means Too Many Requests

            return {
                success: false,
                error: "Too many messages. Please wait before sending again.",
                remaining,
                reset
            }
        }

        // using the Message schema from tanstack realtime. Message is in lib/realtime.

        const message: Message = {
            id: nanoid(),
            sender,
            text,
            timeStamp: Date.now(),
            roomId,
        }

        // add message to history. (add in redis).
        // Then emit/announce an event in the roomId.

        await Promise.all([
            redis.rpush(`messages:${roomId}`, { ...message, token: auth.token }),
            realtime.channel(roomId).emit("chat.message", message),
            ]);



        if (text.trim().toLowerCase().startsWith("@ai")){
            const prompt = text.replace(/^@ai\s*/i, "").trim();

            if (prompt){
                //  Emitting typing indicator so both users see "AI Assistant is typing..."
                await realtime.channel(roomId).emit("chat.typing", {
                    sender: "AI Assistant",
                    typing: true
                });

                try{
                    // Fetch last 15 messages from Redis for conversation context

                    const recentMessages = await redis.lrange<Message>(`messages:${roomId}`, -15, -1);

                    const chatContext = recentMessages
                    .map((m) => `${m.sender}: ${m.text}`)
                    .join("\n");

                    const response = await ai.models.generateContent({
                        model: "gemini-3.5-flash-lite",
                        contents: `You are a helpful, concise AI assistant inside a private ephemeral chat room.
                            Here is the recent conversation history:
                            ${chatContext}

                            User (${sender}) asked: ${prompt}
                            Keep your response clear, direct, and concise (under 150 words unless code or a detailed list is requested).`,
                    });
                    
                    const aiReplyText = response.text || "Sorry, I couldn't generate a response.";
                    
                    const aiMessage: Message = {
                        id: nanoid(),
                        sender: "AI Assistant",
                        text: aiReplyText,
                        timeStamp: Date.now(),
                        roomId,
                    };

                    // Save AI message to Redis (no user token needed) & emit to both users
                    await Promise.all([
                        redis.rpush(`messages:${roomId}`, aiMessage),
                        realtime.channel(roomId).emit("chat.message",aiMessage )
                    ])
                
                } catch(aiError) {
                    console.error("Gemini AI Error: ", aiError);
                    // Send a graceful fallback message in chat instead of crashing the request

                    const fallbackMessage: Message = {
                        id : nanoid(),
                        sender: "AI Assistant",
                        text: "⚠️ AI is temporarily unavailable. Please try again in a moment.",
                        timeStamp: Date.now(),
                        roomId,
                    };

                    await Promise.all([
                        redis.rpush(`messages:${roomId}`, fallbackMessage),
                        realtime.channel(roomId).emit("chat.message", fallbackMessage),
                    ])
                   
                
                } finally{
                    // Stop the AI typing indicator
                    await realtime.channel(roomId).emit("chat.typing", {
                        sender: "AI Assistant",
                        typing: false,
                    });
                }
            }
        }

        // check how much time is left
        const timeRemaining = await redis.ttl(`meta:${roomId}`)
        
        // after it expires delete the chat
        // Delete all the history of this room id
        // also delete the room.
        
        await Promise.all([
            redis.expire(`messages:${roomId}`, timeRemaining),
            redis.expire(`history:${roomId}`, timeRemaining),
            redis.expire(roomId, timeRemaining),
            ]);

        return {
            success: true,
            remaining,
            reset
        };
    } catch(serverError:any){
        console.error("Internal Server Catch-Block triggered:", serverError);
            set.status = 500; // Define explicit Server Error boundary
            return {
                success: false,
                error: serverError?.message || "An internal error occurred while parsing message data."
            };
        }

    }, {
        // We expect these two from our client
        query: z.object({roomId: z.string()}),
        body: z.object({
            sender: z.string().max(100),
            text: z.string().max(1000),
        })
    })

    // Message typing api
    .post('/typing', async ({ body, auth }) => {
    const { typing, sender } = body;
    const { roomId } = auth;

    await realtime.channel(roomId).emit("chat.typing", {
        sender,
        typing,
    });

    return { success: true };
    }, {
        query: z.object({
            roomId: z.string()
        }),
        body: z.object({
            sender: z.string().max(100),
            typing: z.boolean(),
        })
    })


    .get("/", async ({auth}) => {
        
        const messages = await redis.lrange<Message>(`messages:${auth.roomId}`, 0, -1)

        // We need to provide token only of the user who is current user. Other user should be kept hidden or undefined.

        return {messages: messages.map((m) => ({
            ...m,
            token: m.token === auth.token ? auth.token : undefined   
        }))
        }

    }, {
        query: z.object({roomId: z.string()})
    }) 

    .post('/read', async ({body, auth}) => {
        const { sender} = body;
        const {roomId} = auth;
        const readAt = Date.now();

        await realtime.channel(roomId).emit("chat.read", {
            reader: sender,
            readAt,
        })

        // 2. (Optional) Saves watermark in Redis with matching room TTL so page refreshes remember it
        const ttl = await redis.ttl(`meta:${roomId}`);
        if (ttl > 0) {
            await redis.set(`readWatermark:${roomId}:${sender}`, readAt, { ex: ttl });
        }
        return {success: true, readAt}
    }, {
        query: z.object({roomId: z.string()}),
        body: z.object({
            sender: z.string().max(100),
        })
    })



export const app = new Elysia({ prefix: '/api' }).use(room).use(message)

// now when using elysia we first write api. and then the eden.ts returned value constant. 
// i.e. api.client.  ....  


// 2. Export Next.js-compatible HTTP method handlers

export const GET = app.fetch 
export const POST = app.fetch 
export const DELETE = app.fetch
export type App = typeof app;
//api.fetch:  Elysia natively adheres to the web standard fetch API. By exporting const GET = app.fetch, you tell nextJs: "Whenever a GET requests hits this folder, let elysia handle it"