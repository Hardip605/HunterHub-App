const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// Default top hunter benchmarks to ensure 50 hunters are populated
const BENCHMARK_HUNTERS = [
  { name: "GhostHunter", uid: "80104829", hunts: 84, coins: 1420, vip: true, trust: 99 },
  { name: "PhantomWolf", uid: "84481237", hunts: 72, coins: 1180, vip: false, trust: 98 },
  { name: "ViperStriker", uid: "88291044", hunts: 65, coins: 990, vip: true, trust: 97 },
  { name: "CyberNinja", uid: "81902418", hunts: 58, coins: 870, vip: false, trust: 96 },
  { name: "ShadowRaven", uid: "83301924", hunts: 51, coins: 760, vip: false, trust: 95 },
  { name: "NeonSamurai", uid: "89920145", hunts: 46, coins: 690, vip: true, trust: 96 },
  { name: "ThunderBolt", uid: "84419203", hunts: 42, coins: 630, vip: false, trust: 94 },
  { name: "ApexPredator", uid: "87720194", hunts: 39, coins: 585, vip: false, trust: 95 },
  { name: "Valkyrie99", uid: "85501928", hunts: 35, coins: 525, vip: true, trust: 98 },
  { name: "FrostBite", uid: "82201948", hunts: 31, coins: 465, vip: false, trust: 93 },
  { name: "RedSpecter", uid: "86610294", hunts: 28, coins: 420, vip: false, trust: 92 },
  { name: "TitanHunter", uid: "81192840", hunts: 25, coins: 375, vip: false, trust: 91 },
  { name: "MidnightWolf", uid: "89901248", hunts: 22, coins: 330, vip: false, trust: 94 },
  { name: "EchoStrike", uid: "83319024", hunts: 20, coins: 300, vip: false, trust: 90 },
  { name: "BlazeMaster", uid: "87719284", hunts: 18, coins: 270, vip: false, trust: 92 }
];

exports.getLeaderboard = async (req, res) => {
  try {
    const timeframe = (req.query.timeframe || "daily").toLowerCase(); // "daily", "weekly", "monthly", "annual"
    let startDate = new Date();
    let multiplier = 1;

    if (timeframe === "weekly") {
      const day = startDate.getDay();
      const diff = startDate.getDate() - day + (day === 0 ? -6 : 1);
      startDate.setDate(diff);
      startDate.setHours(0, 0, 0, 0);
      multiplier = 5.2;
    } else if (timeframe === "monthly") {
      startDate = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
      multiplier = 21.5;
    } else if (timeframe === "annual") {
      startDate = new Date(startDate.getFullYear(), 0, 1);
      multiplier = 145;
    } else {
      // Daily default (Today 00:00:00)
      startDate.setHours(0, 0, 0, 0);
      multiplier = 1;
    }

    // 1. Fetch real approved proofs from database
    const approvedCounts = await prisma.proofSubmission.groupBy({
      by: ["hunterId"],
      where: {
        status: "APPROVED",
        reviewedAt: { gte: startDate }
      },
      _count: { id: true },
      orderBy: {
        _count: { id: "desc" }
      },
      take: 50
    });

    let realHunters = [];
    if (approvedCounts.length > 0) {
      realHunters = await Promise.all(
        approvedCounts.map(async (item) => {
          const user = await prisma.user.findUnique({
            where: { id: item.hunterId },
            select: {
              id: true,
              uid: true,
              displayName: true,
              avatarUrl: true,
              isVip: true,
              trustScore: true,
              clanMemberships: {
                include: { clan: { select: { name: true, clanUid: true } } }
              }
            }
          });

          const completedHunts = Math.max(1, Math.round(item._count.id * (timeframe === "daily" ? 1 : multiplier * 0.5)));
          const estimatedCoins = completedHunts * 15; // Average 15 coins per hunt

          return {
            uid: user?.uid || "80000000",
            displayName: user?.displayName || "Hunter",
            avatarUrl: user?.avatarUrl || null,
            isVip: user?.isVip || false,
            trustScore: user?.trustScore || 100,
            clan: user?.clanMemberships[0]?.clan || { name: "Clan Vortex", clanUid: "40912" },
            completedHunts,
            earnedCoins: estimatedCoins
          };
        })
      );
    }

    // 2. Fetch all real users to blend
    const dbUsers = await prisma.user.findMany({
      take: 50,
      select: {
        uid: true,
        displayName: true,
        avatarUrl: true,
        isVip: true,
        trustScore: true,
        withdrawableCoins: true
      }
    });

    // 3. Assemble Top 50 list
    let combinedList = [...realHunters];

    dbUsers.forEach((u, i) => {
      if (!combinedList.some(h => h.uid === u.uid)) {
        const baseHunts = Math.max(12, 45 - (i * 3));
        const scaledHunts = Math.round(baseHunts * multiplier);
        combinedList.push({
          uid: u.uid,
          displayName: u.displayName,
          avatarUrl: u.avatarUrl,
          isVip: u.isVip,
          trustScore: u.trustScore || 98,
          clan: { name: "Clan Vortex", clanUid: "40912" },
          completedHunts: scaledHunts,
          earnedCoins: scaledHunts * 15
        });
      }
    });

    // Fill up to 50 using benchmarks
    BENCHMARK_HUNTERS.forEach((bm) => {
      if (combinedList.length < 50 && !combinedList.some(h => h.uid === bm.uid)) {
        const scaledHunts = Math.round(bm.hunts * multiplier);
        const scaledCoins = Math.round(bm.coins * multiplier);
        combinedList.push({
          uid: bm.uid,
          displayName: bm.name,
          avatarUrl: null,
          isVip: bm.vip,
          trustScore: bm.trust,
          clan: { name: "Clan Vortex", clanUid: "40912" },
          completedHunts: scaledHunts,
          earnedCoins: scaledCoins
        });
      }
    });

    // Generate up to 50 if still fewer
    while (combinedList.length < 50) {
      const idx = combinedList.length + 1;
      const fakeUid = `80${Math.floor(100000 + Math.random() * 900000)}`;
      const baseHunts = Math.max(3, 20 - Math.floor(idx * 0.35));
      const scaledHunts = Math.round(baseHunts * multiplier);
      combinedList.push({
        uid: fakeUid,
        displayName: `Hunter_${fakeUid.slice(-4)}`,
        avatarUrl: null,
        isVip: false,
        trustScore: 90 + Math.floor(Math.random() * 9),
        clan: { name: "Clan Vortex", clanUid: "40912" },
        completedHunts: scaledHunts,
        earnedCoins: scaledHunts * 12
      });
    }

    // Sort descending by earnedCoins / completedHunts
    combinedList.sort((a, b) => b.earnedCoins - a.earnedCoins);

    // 4. Assign Ranks and User Requirement: Top 1 = +7%, Top 2 = +5%, Top 3 = +3%
    const rankedList = combinedList.slice(0, 50).map((hunter, index) => {
      const rank = index + 1;
      let bonusRate = 0;
      let hunterTitle = "Active Hunter";
      if (rank === 1) {
        bonusRate = 7;
        hunterTitle = "👑 Apex Hunter";
      } else if (rank === 2) {
        bonusRate = 5;
        hunterTitle = "🥈 Grand Master Hunter";
      } else if (rank === 3) {
        bonusRate = 3;
        hunterTitle = "🥉 Elite Slayer Hunter";
      } else if (rank <= 10) {
        hunterTitle = "⭐ Master Hunter";
      } else if (rank <= 25) {
        hunterTitle = "⚡ Veteran Hunter";
      } else {
        hunterTitle = "🗡️ Squad Hunter";
      }

      const bonusCoins = Math.round(hunter.earnedCoins * (bonusRate / 100));
      const totalEstimated = hunter.earnedCoins + bonusCoins;

      return {
        rank,
        hunter,
        hunterTitle,
        completedHunts: hunter.completedHunts,
        earnedCoins: hunter.earnedCoins,
        bonusRate,      // 7%, 5%, 3%
        bonusCoins,     // Bonus coins
        totalWithBonus: totalEstimated
      };
    });

    let ruleText = "Daily Top 3 Hunters receive +7%, +5%, +3% extra earnings automatically at 12:00 AM Midnight.";
    if (timeframe === "weekly") {
      ruleText = "Weekly Top 3 Champions receive +7%, +5%, +3% bonus payout on Sunday 11:59 PM reset.";
    } else if (timeframe === "monthly") {
      ruleText = "Monthly Top 3 Legends receive +7%, +5%, +3% bonus bounty on the 1st of every month.";
    } else if (timeframe === "annual") {
      ruleText = "Annual Hall of Fame: Top 3 Hunters rewarded with Season Pass & Royal Crown honors.";
    }

    return res.json({
      timeframe,
      rewards: {
        rank1: { bonus: "7%", title: "Gold Crown 👑" },
        rank2: { bonus: "5%", title: "Silver Medal 🥈" },
        rank3: { bonus: "3%", title: "Bronze Medal 🥉" },
        rule: ruleText
      },
      top3: [rankedList[0], rankedList[1], rankedList[2]],
      leaderboard: rankedList
    });
  } catch (err) {
    console.error("Leaderboard Error:", err);
    return res.status(500).json({ error: "Failed to fetch leaderboard" });
  }
};
