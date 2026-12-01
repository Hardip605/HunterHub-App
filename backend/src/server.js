const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const path = require("path");
require("dotenv").config();

const apiRoutes = require("./routes/api");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"]
  }
});

app.use(cors());
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ limit: "25mb", extended: true }));

// Serve uploaded screenshots statically
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

// Disable caching for instant UI updates during development/testing
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  next();
});

// Serve client application directly from server (Zero CORS or file protocol issues)
app.use(express.static(path.join(__dirname, "../../client"), { 
  index: false,
  etag: false,
  lastModified: false,
  setHeaders: (res) => {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  }
}));

// Mount API routes
app.use("/api", apiRoutes);

// Official Public Landing Website
app.get("/landing", (req, res) => {
  res.sendFile(path.join(__dirname, "../../client/landing.html"));
});
app.get("/website", (req, res) => {
  res.sendFile(path.join(__dirname, "../../client/landing.html"));
});

// Web App is disabled - HunterHub is strictly Native Android APK Only
app.get("/app", (req, res) => {
  res.redirect("/#download");
});

// Root: Serve Public Website (with fast entry to Web App)
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../../client/landing.html"));
});

// Root healthcheck
app.get("/health", (req, res) => {
  res.json({
    status: "online",
    system: "HunterHub Core API",
    currency: "1 INR = 10 Coins",
    timestamp: new Date().toISOString()
  });
});

// Socket.io for Clan Live Chat & 1-on-1 Direct Messaging
io.on("connection", (socket) => {
  console.log(`🔌 New connection: ${socket.id}`);

  // Join a clan room
  socket.on("join_clan", (clanId) => {
    socket.join(`clan_${clanId}`);
    console.log(`User ${socket.id} joined clan_${clanId}`);
  });

  // Send a clan chat message
  socket.on("send_clan_message", (data) => {
    // Broadcast to everyone in the clan room
    io.to(`clan_${data.clanId}`).emit("new_clan_message", data);
  });

  // Direct 1-on-1 Message
  socket.on("send_dm", (data) => {
    io.to(`user_${data.receiverId}`).emit("new_dm", data);
  });

  socket.on("join_personal", (userId) => {
    socket.join(`user_${userId}`);
  });

  socket.on("disconnect", () => {
    console.log(`User disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 HunterHub Backend Server running on http://localhost:${PORT}`);
  console.log(`🪙 Currency Engine: 1 INR = 10 Coins`);
  console.log(`🔒 Concurrency Lock: 120s Moderator Isolation Active`);
});
