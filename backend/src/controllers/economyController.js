const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const CONFIG_PATH = path.join(__dirname, "../../economy_config.json");

// Default Economy Knobs
const defaultEconomy = {
  costPerReport: 35,        // Requester charges 35 coins per report
  bountyPerHunter: 10,      // Hunter earned 10 coins per report
  minWithdrawalCoins: 500,  // Minimum coins to withdraw (₹50)
  inrPerCoin: 0.10,         // 10 Coins = ₹1
  withdrawalFeePercent: 0,  // 0% platform fee
  allowRegistrations: true
};

function getActiveEconomy() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      return { ...defaultEconomy, ...data };
    }
  } catch (e) {
    console.warn("Could not read economy_config.json, using defaults", e);
  }
  return { ...defaultEconomy };
}

function saveActiveEconomy(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
}

exports.getActiveEconomy = getActiveEconomy;

// GET /api/economy/overview (OWNER ONLY)
exports.getEconomyOverview = async (req, res) => {
  try {
    const config = getActiveEconomy();

    // Aggregate platform metrics
    const users = await prisma.user.findMany({
      select: {
        withdrawableCoins: true,
        nonWithdrawableCoins: true,
        role: true
      }
    });

    const totalUsers = users.length;
    let totalWithdrawableInCirculation = 0;
    let totalNonWithdrawableInCirculation = 0;

    users.forEach(u => {
      totalWithdrawableInCirculation += (u.withdrawableCoins || 0);
      totalNonWithdrawableInCirculation += (u.nonWithdrawableCoins || 0);
    });

    const totalCoinsInCirculation = totalWithdrawableInCirculation + totalNonWithdrawableInCirculation;
    const realInrLiability = totalWithdrawableInCirculation * config.inrPerCoin;

    // Platform Target Stats
    const targets = await prisma.target.findMany({
      select: {
        coinCost: true,
        totalQuota: true,
        completedCount: true,
        bountyPerReport: true
      }
    });

    let totalCoinsSpentByRequesters = 0;
    let totalBountiesPaidToHunters = 0;

    targets.forEach(t => {
      totalCoinsSpentByRequesters += (t.coinCost || 0);
      totalBountiesPaidToHunters += ((t.completedCount || 0) * (t.bountyPerReport || config.bountyPerHunter));
    });

    const platformGrossProfitCoins = totalCoinsSpentByRequesters - totalBountiesPaidToHunters;
    const grossProfitInr = platformGrossProfitCoins * config.inrPerCoin;

    // Profit margin on base rates
    const profitPerReport = config.costPerReport - config.bountyPerHunter;
    const marginPercent = ((profitPerReport / config.costPerReport) * 100).toFixed(1);

    return res.json({
      config,
      profitPerReport,
      marginPercent: parseFloat(marginPercent),
      totalUsers,
      totalCoinsInCirculation,
      totalWithdrawableInCirculation,
      totalNonWithdrawableInCirculation,
      realInrLiability,
      totalCoinsSpentByRequesters,
      totalBountiesPaidToHunters,
      platformGrossProfitCoins,
      grossProfitInr
    });
  } catch (err) {
    console.error("Economy overview error:", err);
    return res.status(500).json({ error: "Failed to fetch economy overview" });
  }
};

// PUT /api/economy/settings (OWNER ONLY)
exports.updateEconomySettings = async (req, res) => {
  try {
    const { costPerReport, bountyPerHunter, minWithdrawalCoins, withdrawalFeePercent } = req.body;
    const current = getActiveEconomy();

    if (costPerReport !== undefined) {
      const val = parseInt(costPerReport, 10);
      if (val < 15) return res.status(400).json({ error: "Cost per report cannot be lower than 15 coins." });
      current.costPerReport = val;
    }

    if (bountyPerHunter !== undefined) {
      const val = parseInt(bountyPerHunter, 10);
      if (val < 1) return res.status(400).json({ error: "Bounty per hunter cannot be lower than 1 coin." });
      if (val >= current.costPerReport) {
        return res.status(400).json({ error: "Bounty per hunter cannot exceed or equal target deploy cost! (Anti-loss violation)" });
      }
      current.bountyPerHunter = val;
    }

    if (minWithdrawalCoins !== undefined) {
      const val = parseInt(minWithdrawalCoins, 10);
      if (val >= 100) current.minWithdrawalCoins = val;
    }

    if (withdrawalFeePercent !== undefined) {
      const val = parseFloat(withdrawalFeePercent);
      if (val >= 0 && val <= 25) current.withdrawalFeePercent = val;
    }

    saveActiveEconomy(current);

    // Audit log
    await prisma.staffAuditLog.create({
      data: {
        staffId: req.user.id,
        action: "OWNER_UPDATE_ECONOMY",
        reason: `Updated economy knobs: Cost=${current.costPerReport}, Bounty=${current.bountyPerHunter}, MinPayout=${current.minWithdrawalCoins}`
      }
    });

    const profitPerReport = current.costPerReport - current.bountyPerHunter;
    const marginPercent = ((profitPerReport / current.costPerReport) * 100).toFixed(1);

    return res.json({
      success: true,
      message: "Supreme Economy Knobs successfully saved by Owner!",
      config: current,
      marginPercent: parseFloat(marginPercent)
    });
  } catch (err) {
    console.error("Update economy error:", err);
    return res.status(500).json({ error: "Failed to update economy settings" });
  }
};
