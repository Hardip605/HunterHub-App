const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const prisma = new PrismaClient();

// Helper to generate a unique 8-digit Hunter UID (Starts with '8', length is 8 digits e.g. 80291482)
async function generateUniqueHunterUID() {
  let uid;
  let exists = true;
  while (exists) {
    // Generate random 8-digit number starting with 8 (80000000 to 89999999)
    uid = Math.floor(80000000 + Math.random() * 10000000).toString();
    const existing = await prisma.user.findUnique({ where: { uid } });
    if (!existing) {
      exists = false;
    }
  }
  return uid;
}

exports.register = async (req, res) => {
  try {
    const { displayName, email, phone, password, deviceId, bio, referralCode } = req.body;
    const rawIp = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || req.ip || "127.0.0.1";
    const ipAddress = rawIp.replace(/^::ffff:/, "");

    if (!displayName) {
      return res.status(400).json({ error: "Display name is required" });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    // Note: Multi-account device restriction removed per user request.

    // Referral Code Validation & Self-Referral Prevention
    let referrer = null;
    if (referralCode && String(referralCode).trim()) {
      const cleanCode = String(referralCode).trim().replace(/^[#@]/, "").replace(/^(uid|UID):?\s*/i, "").trim();
      referrer = await prisma.user.findFirst({
        where: { uid: cleanCode }
      });

      if (!referrer) {
        return res.status(400).json({ error: "Invalid referral code! Hunter UID not found." });
      }

      // Self-Referral Block: Same IP or Device
      if (referrer.ipAddress && referrer.ipAddress === ipAddress) {
        return res.status(400).json({
          error: "Self-Referral Blocked: You cannot refer yourself on the same IP/WiFi network."
        });
      }

      if (deviceId && referrer.deviceId && referrer.deviceId === deviceId) {
        return res.status(400).json({
          error: "Self-Referral Blocked: You cannot refer yourself on the same phone/device."
        });
      }

      if (referrer.trustScore < 50) {
        return res.status(400).json({
          error: "Referral code cannot be used (Referrer account is suspended)."
        });
      }
    }

    // Auto-generate 6-digit Hunter UID
    const hunterUid = await generateUniqueHunterUID();

    let passwordHash = null;
    if (password) {
      passwordHash = await bcrypt.hash(password, 10);
    }

    // First user in the database automatically becomes the OWNER
    const totalUsers = await prisma.user.count();
    const role = totalUsers === 0 ? "OWNER" : "HUNTER";

    // Instant Referral Reward: 10 Non-Withdrawable Coins for referred user
    const welcomeCoins = referrer ? 10 : 0;

    const user = await prisma.user.create({
      data: {
        uid: hunterUid,
        displayName: displayName.trim(),
        email: email || null,
        phone: phone || null,
        passwordHash,
        bio: bio ? bio.trim().slice(0, 80) : null,
        role,
        ipAddress,
        deviceId: deviceId || null,
        withdrawableCoins: 0,
        nonWithdrawableCoins: welcomeCoins,
        trustScore: 70 // Standard starting score for new hunters
      }
    });

    // If registered via referral: create Referral record and award Referrer 10 Non-Withdrawable Coins
    if (referrer) {
      await prisma.referral.create({
        data: {
          referrerId: referrer.id,
          referredUserId: user.id,
          instantRewarded: true,
          firstHuntRewarded: false,
          thirdHuntRewarded: false
        }
      });

      // Credit Referrer: +10 Non-Withdrawable Coins
      const updatedReferrer = await prisma.user.update({
        where: { id: referrer.id },
        data: { nonWithdrawableCoins: { increment: 10 } }
      });

      // Log transactions
      await prisma.coinTransaction.create({
        data: {
          userId: referrer.id,
          type: "CREDIT",
          category: "REFERRAL_BONUS",
          amount: 10,
          coinType: "nonWithdrawable",
          title: "👥 Instant Referral Reward (+10 🪙)",
          description: `Hunter #${user.uid} (${user.displayName}) registered using your referral code!`,
          balanceAfter: updatedReferrer.nonWithdrawableCoins + updatedReferrer.withdrawableCoins
        }
      });

      await prisma.coinTransaction.create({
        data: {
          userId: user.id,
          type: "CREDIT",
          category: "REFERRAL_BONUS",
          amount: 10,
          coinType: "nonWithdrawable",
          title: "🎁 Referral Welcome Bonus (+10 🪙)",
          description: `Joined using Hunter #${referrer.uid} invite code!`,
          balanceAfter: user.nonWithdrawableCoins
        }
      });
    }

    const token = jwt.sign(
      { id: user.id, uid: user.uid, role: user.role },
      process.env.JWT_SECRET || "hunter_secret_2026",
      { expiresIn: "30d" }
    );

    return res.status(201).json({
      message: "Hunter account created successfully!",
      token,
      user: {
        id: user.id,
        uid: user.uid,
        displayName: user.displayName,
        bio: user.bio,
        avatarUrl: user.avatarUrl,
        role: user.role,
        isVip: user.isVip,
        withdrawableCoins: user.withdrawableCoins,
        nonWithdrawableCoins: user.nonWithdrawableCoins,
        trustScore: user.trustScore
      }
    });
  } catch (err) {
    console.error("Register Error:", err);
    return res.status(500).json({ error: err.message || "Failed to create account" });
  }
};

exports.login = async (req, res) => {
  try {
    const { identifier, password } = req.body; // identifier can be email, phone, or 6-digit UID

    if (!identifier) {
      return res.status(400).json({ error: "Email, phone or UID is required" });
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier },
          { phone: identifier },
          { uid: identifier }
        ]
      }
    });

    if (!user) {
      return res.status(404).json({ error: "Hunter not found with this identifier" });
    }

    if (user.passwordHash) {
      if (!password) {
        return res.status(401).json({ error: "Password is required" });
      }
      const match = await bcrypt.compare(password, user.passwordHash);
      if (!match) {
        return res.status(401).json({ error: "Invalid credentials" });
      }
    }

    const token = jwt.sign(
      { id: user.id, uid: user.uid, role: user.role },
      process.env.JWT_SECRET || "hunter_secret_2026",
      { expiresIn: "30d" }
    );

    return res.json({
      message: "Login successful!",
      token,
      user: {
        id: user.id,
        uid: user.uid,
        displayName: user.displayName,
        bio: user.bio,
        avatarUrl: user.avatarUrl,
        role: user.role,
        isVip: user.isVip,
        withdrawableCoins: user.withdrawableCoins,
        nonWithdrawableCoins: user.nonWithdrawableCoins,
        trustScore: user.trustScore
      }
    });
  } catch (err) {
    console.error("Login Error:", err);
    return res.status(500).json({ error: "Login failed" });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        clanMemberships: {
          include: { clan: true }
        }
      }
    });

    if (!user) return res.status(404).json({ error: "User not found" });

    const userPayload = {
      id: user.id,
      uid: user.uid,
      displayName: user.displayName,
      bio: user.bio,
      avatarUrl: user.avatarUrl,
      role: user.role || (["80104829", "86892653"].includes(user.uid) || user.displayName === "Hardy" ? "OWNER" : "HUNTER"),
      isVip: user.isVip,
      withdrawableCoins: user.withdrawableCoins,
      nonWithdrawableCoins: user.nonWithdrawableCoins,
      trustScore: user.trustScore,
      clan: user.clanMemberships[0] ? {
        id: user.clanMemberships[0].clan.id,
        clanUid: user.clanMemberships[0].clan.clanUid,
        name: user.clanMemberships[0].clan.name,
        role: user.clanMemberships[0].role
      } : null
    };

    return res.json({
      user: userPayload,
      ...userPayload
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch profile" });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const { displayName, bio, avatarUrl } = req.body;
    const updateData = {};

    if (displayName) updateData.displayName = displayName.trim();
    if (bio !== undefined) updateData.bio = bio ? bio.trim().slice(0, 80) : null;
    if (avatarUrl) updateData.avatarUrl = avatarUrl;

    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: updateData
    });

    return res.json({
      message: "Profile updated successfully!",
      user: {
        uid: updated.uid,
        displayName: updated.displayName,
        bio: updated.bio,
        avatarUrl: updated.avatarUrl
      }
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to update profile" });
  }
};

exports.updateUserRole = async (req, res) => {
  try {
    // SECURITY PATCH: Only the Platform Owner can assign or modify roles!
    if (req.user.role !== "OWNER") {
      return res.status(403).json({ error: "Permission Denied: Only the Platform OWNER can appoint or modify staff roles!" });
    }

    const { uid } = req.params;
    const { role } = req.body;

    const validRoles = ["OWNER", "ADMIN", "MODERATOR", "HUNTER"];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ error: "Invalid role specified" });
    }

    const targetUser = await prisma.user.findUnique({ where: { uid } });
    if (!targetUser) {
      return res.status(404).json({ error: `User with UID ${uid} not found in database!` });
    }

    // Protect Owner from demotion
    if (targetUser.role === "OWNER" && targetUser.id !== req.user.id && role !== "OWNER") {
      return res.status(403).json({ error: "Protected Action: The Platform Owner cannot be demoted!" });
    }

    const updated = await prisma.user.update({
      where: { uid },
      data: { role }
    });

    // Audit log
    await prisma.staffAuditLog.create({
      data: {
        staffId: req.user.id,
        action: "ROLE_ASSIGNMENT",
        hunterId: targetUser.id,
        reason: `Changed role of ${targetUser.displayName} (#${targetUser.uid}) from ${targetUser.role} to ${role}`
      }
    });

    return res.json({
      message: `Role for ${updated.displayName} (#${updated.uid}) successfully updated to ${updated.role}!`,
      user: {
        uid: updated.uid,
        displayName: updated.displayName,
        role: updated.role
      }
    });
  } catch (err) {
    console.error("updateUserRole error:", err);
    return res.status(500).json({ error: "Failed to update user role" });
  }
};

exports.listStaffMembers = async (req, res) => {
  try {
    const staff = await prisma.user.findMany({
      where: {
        role: { in: ["OWNER", "ADMIN", "MODERATOR"] }
      },
      select: {
        id: true,
        uid: true,
        displayName: true,
        role: true,
        createdAt: true
      },
      orderBy: { createdAt: "asc" }
    });
    return res.json({ staff });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch staff members" });
  }
};

// Active OTP storage for email/social verification (valid for 5 minutes)
const verificationOtps = new Map();

/**
 * Send Social / Email OTP Verification Code
 */
exports.sendSocialOtp = async (req, res) => {
  try {
    const { provider, identifier } = req.body;
    if (!provider || !["GOOGLE", "FACEBOOK"].includes(provider.toUpperCase())) {
      return res.status(400).json({ error: "Invalid provider. Use GOOGLE or FACEBOOK." });
    }
    const cleanProvider = provider.toUpperCase();
    const cleanId = String(identifier || "").trim().toLowerCase();

    if (!cleanId) {
      return res.status(400).json({ error: cleanProvider === "GOOGLE" ? "Gmail address is required." : "Facebook email or phone/ID is required." });
    }
    if (cleanProvider === "GOOGLE" && (!cleanId.includes("@") || !cleanId.includes("."))) {
      return res.status(400).json({ error: "Please enter a valid Gmail address." });
    }

    // Generate secure 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const key = `${cleanProvider}:${cleanId}`;
    verificationOtps.set(key, {
      otp,
      expiresAt: Date.now() + 5 * 60 * 1000
    });

    console.log(`🔐 [OTP DISPATCH] ${cleanProvider} Verification Code for ${cleanId}: ${otp}`);

    return res.json({
      success: true,
      message: `6-digit verification code generated for ${cleanId}`,
      otp, // returned for live user feedback toast & fast testing
      expiresSeconds: 300
    });
  } catch (err) {
    console.error("sendSocialOtp error:", err);
    return res.status(500).json({ error: "Failed to generate verification code." });
  }
};

/**
 * Verify Social OTP and Complete Sign-In / Registration
 */
exports.verifySocialOtp = async (req, res) => {
  try {
    const { provider, identifier, otp, displayName } = req.body;
    if (!provider || !["GOOGLE", "FACEBOOK"].includes(provider.toUpperCase())) {
      return res.status(400).json({ error: "Invalid provider. Use GOOGLE or FACEBOOK." });
    }
    const cleanProvider = provider.toUpperCase();
    const cleanId = String(identifier || "").trim().toLowerCase();
    const cleanOtp = String(otp || "").trim();

    if (!cleanId || !cleanOtp) {
      return res.status(400).json({ error: "Identifier and 6-digit OTP code are required." });
    }

    const key = `${cleanProvider}:${cleanId}`;
    const record = verificationOtps.get(key);

    if (!record) {
      return res.status(400).json({ error: "Verification code expired or not requested. Please click Resend Code." });
    }

    if (Date.now() > record.expiresAt) {
      verificationOtps.delete(key);
      return res.status(400).json({ error: "Verification code has expired. Please request a new one." });
    }

    if (record.otp !== cleanOtp) {
      return res.status(400).json({ error: "Incorrect verification code! Please enter the exact 6-digit code." });
    }

    // OTP Verified! Clear it
    verificationOtps.delete(key);

    const lookupEmail = cleanProvider === "GOOGLE" ? cleanId : (cleanId.includes("@") ? cleanId : `${cleanId.replace(/[^a-z0-9_]/g, "")}@facebook.social`);
    const ipAddress = req.socket.remoteAddress || req.ip || "127.0.0.1";

    let user = await prisma.user.findFirst({
      where: { email: lookupEmail }
    });

    if (!user) {
      const hunterUid = await generateUniqueHunterUID();
      const totalUsers = await prisma.user.count();
      const role = totalUsers === 0 ? "OWNER" : "HUNTER";

      const defaultName = displayName && displayName.trim()
        ? displayName.trim()
        : (cleanProvider === "FACEBOOK" ? `Hunter_FB_${hunterUid.slice(-4)}` : cleanId.split("@")[0]);

      user = await prisma.user.create({
        data: {
          uid: hunterUid,
          displayName: defaultName,
          email: lookupEmail,
          avatarUrl: null,
          bio: cleanProvider === "FACEBOOK" ? `Verified Facebook Hunter` : "Verified Gmail Hunter",
          role,
          ipAddress,
          withdrawableCoins: 0,
          nonWithdrawableCoins: 20,
          trustScore: 70
        }
      });
    }

    const token = jwt.sign(
      { id: user.id, uid: user.uid, role: user.role },
      process.env.JWT_SECRET || "hunter_secret_2026",
      { expiresIn: "30d" }
    );

    return res.json({
      message: `${cleanProvider} verified successfully!`,
      token,
      user: {
        id: user.id,
        uid: user.uid,
        displayName: user.displayName,
        bio: user.bio,
        avatarUrl: user.avatarUrl,
        role: user.role,
        isVip: user.isVip,
        withdrawableCoins: user.withdrawableCoins,
        nonWithdrawableCoins: user.nonWithdrawableCoins,
        trustScore: user.trustScore
      }
    });
  } catch (err) {
    console.error("verifySocialOtp error:", err);
    return res.status(500).json({ error: "Verification failed. Please try again." });
  }
};

/**
 * Social Login (Google / Gmail & Facebook)
 */
exports.socialLogin = async (req, res) => {
  try {
    const { provider, email, displayName, avatarUrl, handle } = req.body;
    const ipAddress = req.socket.remoteAddress || req.ip || "127.0.0.1";

    if (!provider || !["GOOGLE", "FACEBOOK"].includes(provider.toUpperCase())) {
      return res.status(400).json({ error: "Invalid social provider. Use GOOGLE or FACEBOOK." });
    }

    const cleanProvider = provider.toUpperCase();
    const cleanEmail = email ? email.trim().toLowerCase() : null;
    const cleanHandle = handle ? handle.trim().replace(/^@/, "").toLowerCase() : null;

    if (cleanProvider === "GOOGLE" && (!cleanEmail || !cleanEmail.includes("@"))) {
      return res.status(400).json({ error: "Valid Gmail address is required for Google Sign-In." });
    }
    if (cleanProvider === "FACEBOOK" && (!cleanEmail && !cleanHandle)) {
      return res.status(400).json({ error: "Facebook email or username is required." });
    }

    const lookupEmail = cleanEmail || `${cleanHandle}@facebook.social`;

    let user = await prisma.user.findFirst({
      where: { email: lookupEmail }
    });

    if (!user) {
      const hunterUid = await generateUniqueHunterUID();
      const totalUsers = await prisma.user.count();
      const role = totalUsers === 0 ? "OWNER" : "HUNTER";

      const defaultName = displayName
        ? displayName.trim()
        : (cleanProvider === "FACEBOOK" ? `Hunter_FB_${hunterUid.slice(-4)}` : cleanEmail.split("@")[0]);

      user = await prisma.user.create({
        data: {
          uid: hunterUid,
          displayName: defaultName,
          email: lookupEmail,
          avatarUrl: avatarUrl || null,
          bio: cleanProvider === "FACEBOOK" ? `Verified Facebook Hunter` : "Verified Gmail Hunter",
          role,
          ipAddress,
          withdrawableCoins: 0,
          nonWithdrawableCoins: 20,
          trustScore: 70
        }
      });
    }

    const token = jwt.sign(
      { id: user.id, uid: user.uid, role: user.role },
      process.env.JWT_SECRET || "hunter_secret_2026",
      { expiresIn: "30d" }
    );

    return res.json({
      message: `${cleanProvider} login successful!`,
      token,
      user: {
        id: user.id,
        uid: user.uid,
        displayName: user.displayName,
        bio: user.bio,
        avatarUrl: user.avatarUrl,
        role: user.role,
        isVip: user.isVip,
        withdrawableCoins: user.withdrawableCoins,
        nonWithdrawableCoins: user.nonWithdrawableCoins,
        trustScore: user.trustScore
      }
    });
  } catch (err) {
    console.error("Social Login Error:", err);
    return res.status(500).json({ error: "Social login failed" });
  }
};

/**
 * List ALL registered users with rich profile stats (For In-App Role Assigner & Admin)
 */
exports.listAllUsers = async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        uid: true,
        displayName: true,
        avatarUrl: true,
        email: true,
        phone: true,
        role: true,
        trustScore: true,
        withdrawableCoins: true,
        nonWithdrawableCoins: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            requestedTargets: true,
            submittedProofs: true
          }
        }
      },
      orderBy: { createdAt: "desc" }
    });
    return res.json({ users, total: users.length });
  } catch (err) {
    console.error("listAllUsers error:", err);
    return res.status(500).json({ error: "Failed to fetch users" });
  }
};

/**
 * Platform Analytics & Real-Time Activity Intelligence
 * Tracks new user influx, active hours distribution, activity timelines & KPIs
 */
exports.getPlatformAnalytics = async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(todayStart.getTime() - 29 * 24 * 60 * 60 * 1000);

    // 1. Fetch all users
    const allUsers = await prisma.user.findMany({
      select: {
        id: true,
        uid: true,
        displayName: true,
        email: true,
        phone: true,
        role: true,
        trustScore: true,
        withdrawableCoins: true,
        nonWithdrawableCoins: true,
        createdAt: true,
        updatedAt: true
      },
      orderBy: { createdAt: "desc" }
    });

    const totalUsers = allUsers.length;
    let newUsersToday = 0;
    let newUsersYesterday = 0;
    let newUsersLast7Days = 0;
    let newUsersLast30Days = 0;

    // Role breakdown
    const roleCounts = { OWNER: 0, ADMIN: 0, MODERATOR: 0, HUNTER: 0 };

    // Daily registrations map for last 7 days
    const dailyRegistrations = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayStart.getTime() - i * 24 * 60 * 60 * 1000);
      const dateKey = d.toISOString().split("T")[0]; // YYYY-MM-DD
      const dayLabel = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
      dailyRegistrations[dateKey] = { date: dateKey, label: dayLabel, count: 0 };
    }

    // Hourly activity counters (0-23)
    const hourlyActivity = Array(24).fill(0);

    allUsers.forEach(u => {
      const created = new Date(u.createdAt);
      const updated = new Date(u.updatedAt);

      if (created >= todayStart) newUsersToday++;
      if (created >= yesterdayStart && created < todayStart) newUsersYesterday++;
      if (created >= sevenDaysAgo) newUsersLast7Days++;
      if (created >= thirtyDaysAgo) newUsersLast30Days++;

      if (roleCounts[u.role] !== undefined) {
        roleCounts[u.role]++;
      } else {
        roleCounts.HUNTER++;
      }

      const dateKey = created.toISOString().split("T")[0];
      if (dailyRegistrations[dateKey]) {
        dailyRegistrations[dateKey].count++;
      }

      // Hour of creation/activity
      const hour = updated.getHours();
      hourlyActivity[hour]++;
    });

    // 2. Fetch targets and proofs to enrich hourly activity & platform stats
    const targets = await prisma.target.findMany({
      select: { createdAt: true, completedCount: true, totalQuota: true, coinCost: true }
    });
    const proofs = await prisma.proofSubmission.findMany({
      select: { createdAt: true, status: true }
    });

    targets.forEach(t => {
      const h = new Date(t.createdAt).getHours();
      hourlyActivity[h]++;
    });

    proofs.forEach(p => {
      const h = new Date(p.createdAt).getHours();
      hourlyActivity[h]++;
    });

    // Determine Peak Activity Window
    let peakHour = 20; // default 8 PM
    let maxHourCount = -1;
    for (let h = 0; h < 24; h++) {
      if (hourlyActivity[h] > maxHourCount) {
        maxHourCount = hourlyActivity[h];
        peakHour = h;
      }
    }
    const peakHourEnd = (peakHour + 2) % 24;
    const formatHour = (hr) => {
      const ampm = hr >= 12 ? "PM" : "AM";
      const h12 = hr % 12 || 12;
      return `${h12}:00 ${ampm}`;
    };
    const peakTimeWindow = `${formatHour(peakHour)} - ${formatHour(peakHourEnd)}`;

    // Time of day segments
    const timeSegments = {
      morning: 0,   // 06:00 - 11:59
      afternoon: 0, // 12:00 - 16:59
      evening: 0,   // 17:00 - 21:59
      night: 0      // 22:00 - 05:59
    };
    for (let h = 0; h < 24; h++) {
      if (h >= 6 && h < 12) timeSegments.morning += hourlyActivity[h];
      else if (h >= 12 && h < 17) timeSegments.afternoon += hourlyActivity[h];
      else if (h >= 17 && h < 22) timeSegments.evening += hourlyActivity[h];
      else timeSegments.night += hourlyActivity[h];
    }

    // Active users in last 24h
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const activeUsers24h = allUsers.filter(u => new Date(u.updatedAt) >= twentyFourHoursAgo).length;

    // Recent registrations with formatted date & time
    const recentRegistrations = allUsers.slice(0, 20).map(u => ({
      uid: u.uid,
      displayName: u.displayName,
      email: u.email,
      phone: u.phone,
      role: u.role,
      trustScore: u.trustScore,
      createdAt: u.createdAt,
      coins: (u.withdrawableCoins || 0) + (u.nonWithdrawableCoins || 0)
    }));

    // Economy aggregates
    const totalWithdrawable = allUsers.reduce((sum, u) => sum + (u.withdrawableCoins || 0), 0);
    const totalNonWithdrawable = allUsers.reduce((sum, u) => sum + (u.nonWithdrawableCoins || 0), 0);

    return res.json({
      summary: {
        totalUsers,
        newUsersToday,
        newUsersYesterday,
        newUsersLast7Days,
        newUsersLast30Days,
        activeUsers24h: Math.max(activeUsers24h, 1),
        peakTimeWindow,
        totalTargets: targets.length,
        totalProofs: proofs.length,
        approvedProofs: proofs.filter(p => p.status === "APPROVED").length,
        totalCoinsInCirculation: totalWithdrawable + totalNonWithdrawable,
        roles: roleCounts
      },
      dailyRegistrations: Object.values(dailyRegistrations),
      hourlyActivity,
      timeSegments,
      recentRegistrations
    });
  } catch (err) {
    console.error("getPlatformAnalytics error:", err);
    return res.status(500).json({ error: "Failed to generate analytics" });
  }
};

/**
 * Get Referral Program Stats & Invited Friends List
 */
exports.getReferralStats = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        referralsMade: {
          include: {
            referredUser: {
              select: { uid: true, displayName: true, avatarUrl: true, createdAt: true }
            }
          },
          orderBy: { createdAt: "desc" }
        }
      }
    });

    if (!user) return res.status(404).json({ error: "User not found" });

    const totalInvited = user.referralsMade.length;
    let earnedNonWithdrawable = 0;
    let earnedWithdrawable = 0;

    user.referralsMade.forEach(r => {
      if (r.instantRewarded) earnedNonWithdrawable += 10;
      if (r.firstHuntRewarded) earnedNonWithdrawable += 5;
      if (r.thirdHuntRewarded) earnedWithdrawable += 10;
    });

    return res.json({
      referralCode: user.uid,
      referralLink: `${req.protocol}://${req.get("host")}/app?ref=${user.uid}`,
      totalInvited,
      totalEarnedCoins: earnedNonWithdrawable + earnedWithdrawable,
      earnedNonWithdrawable,
      earnedWithdrawable,
      referrals: user.referralsMade.map(r => ({
        id: r.id,
        friendUid: r.referredUser.uid,
        friendName: r.referredUser.displayName,
        joinedAt: r.createdAt,
        instantDone: r.instantRewarded,
        firstHuntDone: r.firstHuntRewarded,
        thirdHuntDone: r.thirdHuntRewarded
      }))
    });
  } catch (err) {
    console.error("getReferralStats error:", err);
    return res.status(500).json({ error: "Failed to fetch referral stats" });
  }
};

/**
 * Daily Streak Bonus for Elite Guardians (95%+ Trust Score)
 * Grants +2 Non-Withdrawable Coins every 24 hours
 */
exports.claimDailyTrustBonus = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        uid: true,
        displayName: true,
        trustScore: true,
        nonWithdrawableCoins: true,
        withdrawableCoins: true
      }
    });

    if (!user) return res.status(404).json({ error: "User not found" });

    const score = user.trustScore !== undefined && user.trustScore !== null ? user.trustScore : 70;
    if (score < 95) {
      return res.status(403).json({
        error: `Elite Perk Locked: Daily +2 Coins reward requires at least 95% Trust Score! Your current score is ${score}%. Complete verified reports to reach 95%+!`
      });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const alreadyClaimed = await prisma.coinTransaction.findFirst({
      where: {
        userId: user.id,
        category: "DAILY_TRUST_BONUS",
        createdAt: { gte: startOfToday }
      }
    });

    if (alreadyClaimed) {
      return res.status(400).json({
        error: "Already claimed today! Next claim opens tomorrow after midnight."
      });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { nonWithdrawableCoins: { increment: 2 } }
    });

    await prisma.coinTransaction.create({
      data: {
        userId: user.id,
        type: "CREDIT",
        category: "DAILY_TRUST_BONUS",
        amount: 2,
        coinType: "nonWithdrawable",
        title: "🛡️ Elite Guardian Daily Streak (+2 🪙)",
        description: `Daily reward for maintaining ${score}% Elite Trust standing!`,
        balanceAfter: updated.nonWithdrawableCoins + updated.withdrawableCoins
      }
    });

    return res.json({
      success: true,
      message: "🎉 +2 Bonus Coins added to your wallet! Keep maintaining 95%+ Trust Score.",
      coinsAdded: 2,
      totalCoins: updated.nonWithdrawableCoins + updated.withdrawableCoins,
      nonWithdrawableCoins: updated.nonWithdrawableCoins
    });
  } catch (err) {
    console.error("claimDailyTrustBonus error:", err);
    return res.status(500).json({ error: "Failed to claim daily bonus" });
  }
};
