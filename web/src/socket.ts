import { io } from "socket.io-client";

export const socket = io({ transports: ["websocket", "polling"] });
socket.on("rtt", (_d: unknown, cb?: () => void) => cb?.());
