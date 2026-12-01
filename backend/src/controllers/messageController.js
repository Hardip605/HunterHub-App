const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// Get conversation threads for current user
exports.getConversations = async (req, res) => {
  try {
    const currentUserId = req.user.id;

    // Fetch DMs sent or received by user
    const messages = await prisma.directMessage.findMany({
      where: {
        OR: [
          { senderId: currentUserId },
          { receiverId: currentUserId }
        ]
      },
      include: {
        sender: { select: { id: true, uid: true, displayName: true, avatarUrl: true } },
        receiver: { select: { id: true, uid: true, displayName: true, avatarUrl: true } }
      },
      orderBy: { createdAt: "desc" }
    });

    // Group by other user
    const conversationsMap = new Map();

    messages.forEach(msg => {
      const isSender = msg.senderId === currentUserId;
      const partner = isSender ? msg.receiver : msg.sender;
      if (!conversationsMap.has(partner.id)) {
        conversationsMap.set(partner.id, {
          partner,
          lastMessage: msg.message,
          lastTime: msg.createdAt,
          unreadCount: (!isSender && !msg.isRead) ? 1 : 0
        });
      }
    });

    const conversations = Array.from(conversationsMap.values());
    return res.json({ conversations });
  } catch (err) {
    return res.status(500).json({ error: "Failed to get conversations" });
  }
};

// Get message thread with a specific user (by target UID or user ID)
exports.getThread = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const { partnerId } = req.params;

    // Check if partnerId is 8-digit UID or UUID
    let partner = await prisma.user.findFirst({
      where: {
        OR: [
          { id: partnerId },
          { uid: partnerId }
        ]
      },
      select: { id: true, uid: true, displayName: true, avatarUrl: true, trustScore: true }
    });

    if (!partner) {
      return res.status(404).json({ error: "Hunter not found" });
    }

    const messages = await prisma.directMessage.findMany({
      where: {
        OR: [
          { senderId: currentUserId, receiverId: partner.id },
          { senderId: partner.id, receiverId: currentUserId }
        ]
      },
      orderBy: { createdAt: "asc" }
    });

    // Mark partner's unread messages as read
    await prisma.directMessage.updateMany({
      where: {
        senderId: partner.id,
        receiverId: currentUserId,
        isRead: false
      },
      data: { isRead: true }
    });

    return res.json({ partner, messages });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch chat thread" });
  }
};

// Send direct message
exports.sendMessage = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const { targetUid, message } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message cannot be empty" });
    }

    // Find receiver by 8-digit UID or ID
    const receiver = await prisma.user.findFirst({
      where: {
        OR: [
          { uid: targetUid },
          { id: targetUid }
        ]
      }
    });

    if (!receiver) {
      return res.status(404).json({ error: "Target hunter not found with UID " + targetUid });
    }

    if (receiver.id === currentUserId) {
      return res.status(400).json({ error: "You cannot message yourself!" });
    }

    const newDM = await prisma.directMessage.create({
      data: {
        senderId: currentUserId,
        receiverId: receiver.id,
        message: message.trim()
      }
    });

    return res.status(201).json({ message: "Message sent", dm: newDM });
  } catch (err) {
    return res.status(500).json({ error: "Failed to send message" });
  }
};
