const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// Helper to generate a unique 5-digit Clan UID
async function generateUniqueClanUID() {
  let uid;
  let exists = true;
  while (exists) {
    uid = Math.floor(10000 + Math.random() * 90000).toString();
    const existing = await prisma.clan.findUnique({ where: { clanUid: uid } });
    if (!existing) exists = false;
  }
  return uid;
}

// Admin slots per Clan Level
const LEVEL_ADMIN_LIMITS = {
  1: 1, // Lvl 1: 1 Co-Leader
  2: 2, // Lvl 2: 2 Co-Leaders
  3: 3, // Lvl 3: 3 Co-Leaders
  4: 5  // Lvl 4+: 5 Co-Leaders
};

exports.createClan = async (req, res) => {
  try {
    const { name, avatarUrl, bulletin } = req.body;
    if (!name) return res.status(400).json({ error: "Clan name is required" });

    // Check if user already in a clan
    const inClan = await prisma.clanMember.findFirst({
      where: { userId: req.user.id }
    });
    if (inClan) return res.status(400).json({ error: "You are already a member of a Clan!" });

    const clanUid = await generateUniqueClanUID();

    const clan = await prisma.clan.create({
      data: {
        clanUid,
        name: name.trim(),
        avatarUrl: avatarUrl || null,
        bulletin: bulletin ? bulletin.trim() : null,
        level: 1,
        exp: 0,
        members: {
          create: {
            userId: req.user.id,
            role: "LEADER"
          }
        }
      },
      include: { members: true }
    });

    return res.status(201).json({ message: "Clan created successfully!", clan });
  } catch (err) {
    return res.status(500).json({ error: "Failed to create clan" });
  }
};

exports.getClanDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const clan = await prisma.clan.findFirst({
      where: {
        OR: [{ id }, { clanUid: id }]
      },
      include: {
        members: {
          include: {
            user: { select: { id: true, uid: true, displayName: true, avatarUrl: true } }
          },
          orderBy: { contributedHunts: "desc" }
        },
        messages: {
          take: 30,
          orderBy: { createdAt: "asc" }
        }
      }
    });

    if (!clan) return res.status(404).json({ error: "Clan not found" });

    const allowedAdmins = LEVEL_ADMIN_LIMITS[clan.level] || 1;
    const currentAdmins = clan.members.filter(m => m.role === "CO_LEADER").length;

    return res.json({
      clan,
      adminSlotInfo: {
        currentAdmins,
        allowedAdmins,
        slotsLeft: Math.max(0, allowedAdmins - currentAdmins)
      }
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch clan" });
  }
};

exports.getMyClan = async (req, res) => {
  try {
    // Look up user's clan membership
    let membership = await prisma.clanMember.findFirst({
      where: { userId: req.user.id },
      include: { clan: true }
    });

    let clanId;
    if (membership) {
      clanId = membership.clanId;
    } else {
      // Default to the flagship demo clan: Clan Vortex ("40912")
      const defaultClan = await prisma.clan.findUnique({
        where: { clanUid: "40912" }
      });
      if (defaultClan) {
        // Auto-join demo user to Clan Vortex for seamless onboarding
        try {
          await prisma.clanMember.create({
            data: {
              clanId: defaultClan.id,
              userId: req.user.id,
              role: "MEMBER",
              contributedHunts: 5
            }
          });
        } catch (_) {}
        clanId = defaultClan.id;
      }
    }

    if (!clanId) {
      return res.status(404).json({ error: "No clan found" });
    }

    const clan = await prisma.clan.findUnique({
      where: { id: clanId },
      include: {
        members: {
          include: {
            user: { select: { id: true, uid: true, displayName: true, avatarUrl: true } }
          },
          orderBy: { contributedHunts: "desc" }
        },
        messages: {
          take: 40,
          orderBy: { createdAt: "asc" }
        }
      }
    });

    const allowedAdmins = LEVEL_ADMIN_LIMITS[clan.level] || 1;
    const currentAdmins = clan.members.filter(m => m.role === "CO_LEADER").length;

    return res.json({
      clan,
      adminSlotInfo: {
        currentAdmins,
        allowedAdmins,
        slotsLeft: Math.max(0, allowedAdmins - currentAdmins)
      }
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch user clan" });
  }
};

exports.sendClanMessage = async (req, res) => {
  try {
    const { clanId } = req.params;
    const { message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message cannot be empty" });
    }

    const newMsg = await prisma.clanMessage.create({
      data: {
        clanId,
        senderId: req.user.id,
        senderName: req.user.displayName || "Hunter",
        senderAvatar: req.user.avatarUrl || null,
        message: message.trim()
      }
    });

    return res.status(201).json({ message: "Message sent", clanMessage: newMsg });
  } catch (err) {
    return res.status(500).json({ error: "Failed to send clan message" });
  }
};

exports.getClanWarLeaderboard = async (req, res) => {
  try {
    // Pre-computed weekly war rankings for top clans
    const clans = [
      {
        rank: 1,
        name: "Clan Vortex",
        clanUid: "40912",
        level: 3,
        membersCount: 28,
        weeklyHunts: 1450,
        prize: "2,500 🪙",
        crestColor: "amber",
        badge: "👑 Rank 1"
      },
      {
        rank: 2,
        name: "Shadow Syndicate",
        clanUid: "39201",
        level: 3,
        membersCount: 26,
        weeklyHunts: 1120,
        prize: "1,500 🪙",
        crestColor: "slate",
        badge: "🥈 Rank 2"
      },
      {
        rank: 3,
        name: "Cyber Phantoms",
        clanUid: "51884",
        level: 2,
        membersCount: 22,
        weeklyHunts: 890,
        prize: "1,000 🪙",
        crestColor: "amber-700",
        badge: "🥉 Rank 3"
      },
      {
        rank: 4,
        name: "Silent Assassins",
        clanUid: "12840",
        level: 2,
        membersCount: 20,
        weeklyHunts: 640,
        prize: "500 🪙",
        crestColor: "slate-600",
        badge: "#4"
      },
      {
        rank: 5,
        name: "WePlay Night Watch",
        clanUid: "77219",
        level: 1,
        membersCount: 15,
        weeklyHunts: 430,
        prize: "250 🪙",
        crestColor: "slate-600",
        badge: "#5"
      }
    ];

    return res.json({
      season: "Season 12 • Week 4",
      resetIn: "2 Days 14 Hours",
      totalPrizePool: "5,750 🪙",
      clans
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to get war leaderboard" });
  }
};

exports.promoteMember = async (req, res) => {
  try {
    const { clanId, targetUserId } = req.body;

    // Verify requesting user is the LEADER
    const requester = await prisma.clanMember.findUnique({
      where: { clanId_userId: { clanId, userId: req.user.id } }
    });
    if (!requester || requester.role !== "LEADER") {
      return res.status(403).json({ error: "Only the Clan Leader can promote members!" });
    }

    const clan = await prisma.clan.findUnique({
      where: { id: clanId },
      include: { members: true }
    });

    const allowedAdmins = LEVEL_ADMIN_LIMITS[clan.level] || 1;
    const currentAdmins = clan.members.filter(m => m.role === "CO_LEADER").length;

    if (currentAdmins >= allowedAdmins) {
      return res.status(400).json({
        error: `Admin slots full! Clan Level ${clan.level} allows max ${allowedAdmins} Co-Leaders. Level up clan to unlock more slots!`
      });
    }

    await prisma.clanMember.update({
      where: { clanId_userId: { clanId, userId: targetUserId } },
      data: { role: "CO_LEADER" }
    });

    return res.json({ message: "Member successfully promoted to Co-Leader!" });
  } catch (err) {
    return res.status(500).json({ error: "Failed to promote member" });
  }
};
