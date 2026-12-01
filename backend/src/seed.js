const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function seed() {
  console.log("🌱 Seeding Hunter Network Database...");

  // 1. Create Owner User
  const passwordHash = await bcrypt.hash("admin123", 10);
  const owner = await prisma.user.upsert({
    where: { uid: "80104829" },
    update: {},
    create: {
      uid: "80104829",
      displayName: "GhostHunter",
      bio: "Target Enforcement & Community Hunter",
      email: "owner@hunternetwork.com",
      passwordHash,
      role: "OWNER",
      isVip: true,
      trustScore: 98,
      withdrawableCoins: 650,    // ₹65.00
      nonWithdrawableCoins: 800  // ₹80.00
    }
  });
  console.log(`✅ Owner created: ${owner.displayName} (UID: ${owner.uid})`);

  // 2. Create Clan Vortex
  const clan = await prisma.clan.upsert({
    where: { clanUid: "40912" },
    update: {},
    create: {
      clanUid: "40912",
      name: "Clan Vortex",
      bulletin: "Sabhi members WePlay Room #402 ke target ko hunt karo! Weekly clan war jeetni hai!",
      level: 3,
      exp: 2850,
      members: {
        create: {
          userId: owner.id,
          role: "LEADER",
          contributedHunts: 128
        }
      }
    }
  });
  console.log(`✅ Clan created: ${clan.name} (UID: ${clan.clanUid})`);

  // 3. Create Live Targets with Priority Boosted Rewards (Highest reward on top)
  const target1 = await prisma.target.create({
    data: {
      platform: "WEPLAY",
      targetUid: "9988776",
      targetName: "ScamMod_Urgent",
      targetProfilePic: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80",
      category: "Impersonating others",
      customNote: "Urgent! Fake moderator account stealing user passwords. Report ASAP!",
      packType: "50",
      totalQuota: 50,
      completedCount: 18,
      coinCost: 1500,
      bountyPerReport: 25, // 25 Coins (₹2.50) -> BOOSTED REWARD!
      status: "ACTIVE",
      requesterId: owner.id
    }
  });

  const target2 = await prisma.target.create({
    data: {
      platform: "WEPLAY",
      targetUid: "8920141",
      targetName: "ToxicPlayer_99",
      targetProfilePic: "https://images.unsplash.com/photo-1566492031773-4f4e44671857?w=600&auto=format&fit=crop&q=80",
      category: "Verbal Abuse",
      customNote: "Abusing mic in Room #402. Select Verbal Abuse reason in WePlay.",
      packType: "50",
      totalQuota: 50,
      completedCount: 34,
      coinCost: 1100,
      bountyPerReport: 15, // 15 Coins (₹1.50)
      status: "ACTIVE",
      requesterId: owner.id
    }
  });

  const target3 = await prisma.target.create({
    data: {
      platform: "WEPLAY",
      targetUid: "4421099",
      targetName: "DiamondSeller_Fraud",
      targetProfilePic: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=600&auto=format&fit=crop&q=80",
      category: "Scam Seller",
      customNote: "Selling fake WePlay diamonds in party rooms.",
      packType: "30",
      totalQuota: 30,
      completedCount: 12,
      coinCost: 750,
      bountyPerReport: 10, // 10 Coins (₹1.00) Standard
      status: "ACTIVE",
      requesterId: owner.id
    }
  });

  console.log(`✅ 3 Targets seeded successfully!`);
}

seed().catch(console.error).finally(() => prisma.$disconnect());
