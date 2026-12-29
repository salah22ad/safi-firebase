const {createHash, timingSafeEqual} = require("node:crypto");
const {HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");

const invalid = {status: "INVALID"};
const profileFields = [
  "name", "email", "phone", "roleCode", "employeeCode", "roleTitle",
  "jobDescription", "employeeId", "defaultBoxId", "defaultStoreId",
  "maxDiscountPercent", "permissions", "isActive"
];

// Match SecurityHelper.hashPassword for existing records. Never accept the
// stored digest itself as a sign-in credential or return it to the client.
module.exports = async function passwordLogin(data) {
  const {lookupKey, password, deviceId, deviceMap} = data;
  if (typeof lookupKey !== "string" || !/^(em|ph)_[a-f0-9]{64}$/.test(lookupKey) ||
      typeof password !== "string" || !password.trim() || password.length > 4096 ||
      typeof deviceId !== "string" || !/^[a-zA-Z0-9-]{1,128}$/.test(deviceId)) return invalid;

  const db = admin.firestore();
  const digest = createHash("sha256").update(password, "utf8").digest();
  return db.runTransaction(async tx => {
    const index = (await tx.get(db.collection("employee_login_index").doc(lookupKey))).data();
    if (!index || !index.companyId || !index.memberId) return invalid;
    const {companyId, memberId} = index;
    const ref = db.collection("companies").doc(companyId).collection("members").doc(memberId);
    const member = (await tx.get(ref)).data();
    if (!member || member.uid !== memberId || member.role === "owner" ||
        typeof member.passwordHash !== "string" || !/^[a-f0-9]{64}$/.test(member.passwordHash) ||
        !timingSafeEqual(digest, Buffer.from(member.passwordHash, "hex"))) return invalid;

    // An obsolete email/phone index must not authenticate a renamed member.
    const identifier = lookupKey.startsWith("em_") ? member.email : member.phone;
    if (!identifier || createHash("sha256").update(identifier).digest("hex") !== lookupKey.slice(3)) return invalid;
    if (index.isActive !== true || member.isActive !== true || member.isDeleted) return {status:"DISABLED"};

    const devices = member.devices || {};
    const maxDevices = Number.isSafeInteger(member.max_devices) && member.max_devices > 0 ? member.max_devices : 1;
    const activeDevices = Object.entries(devices).map(([id,d]) => ({
      deviceId:id, deviceName:d?.deviceName || "Device", platform:d?.platform || "android"
    }));
    if (!Object.hasOwn(devices,deviceId) && activeDevices.length>=maxDevices &&
        typeof data.requestRemoval==="string" && Object.hasOwn(devices,data.requestRemoval))
      return require("./deviceRequests").request(tx,ref,member,data.requestRemoval);
    if (!Object.hasOwn(devices,deviceId) && activeDevices.length >= maxDevices) {
      return {status:"LIMIT", maxDevices, activeDevices, targetDocPath:ref.path};
    }
    // A signing failure must abort registration. Only return the token after commit.
    const role = member.role || "employee";
    let customToken;
    try {
      customToken = await admin.auth().createCustomToken(memberId, {companyId, role, deviceId});
    } catch (error) {
      const message = String(error.message || "");
      let reason = "TOKEN_SIGNING";
      if (/SERVICE_DISABLED|has not been used|API.*disabled/i.test(message)) {
        reason = "SIGNING_API_DISABLED";
      } else if (/signBlob/i.test(message) && /permission denied|denied on resource|PERMISSION_DENIED/i.test(message)) {
        reason = "SIGNBLOB_DENIED";
      }
      logger.error("Employee token creation failed", {reason, code: error.code || "unknown"});
      throw new HttpsError("failed-precondition", reason);
    }
    // Only expose the GL link for the member, never the HR document.
    let employeeAccountId;
    if (typeof member.employeeId === "string" && member.employeeId && !member.employeeId.includes("/")) {
      const emp = (await tx.get(ref.parent.parent.collection("employees").doc(member.employeeId))).data();
      if (emp && !emp.isDeleted && typeof emp.accountId === "string") employeeAccountId = emp.accountId;
    }
    const now = admin.firestore.FieldValue.serverTimestamp();
    const text = v => typeof v === "string" ? v.slice(0,128) : "";
    if ((member.employeeAccountId || null) !== (employeeAccountId || null)) {
      tx.set(ref,{employeeAccountId:employeeAccountId || null,serverUpdatedAt:now},{merge:true});
      tx.set(ref.parent.parent.collection("sync_beacons").doc("master"),
        {masterVer:admin.firestore.FieldValue.increment(1)},{merge:true});
    }
    tx.create(ref.parent.parent.collection("staff_history").doc(), {
      action:"LOGIN", memberId, name:text(member.name), actor:memberId,
      binding:Object.hasOwn(devices,deviceId) ? devices[deviceId]?.binding || null : require("node:crypto").randomUUID(),
      deviceId, deviceName:text(deviceMap?.deviceName) || "Android", appVersion:text(deviceMap?.appVersion),
      createdAt:now
    });

    tx.set(ref, {devices:{[deviceId]:{
      binding:Object.hasOwn(devices,deviceId) ? devices[deviceId]?.binding || null : require("node:crypto").randomUUID(),
      deviceId, deviceName:text(deviceMap?.deviceName) || "Android",
      deviceModel:text(deviceMap?.deviceModel), appVersion:text(deviceMap?.appVersion),
      platform:"android", lastSeenAt:now, lastSeenMs:Date.now()
    }}, lastLoginAt:now}, {merge:true});
    const memberData = Object.fromEntries(profileFields.filter(k => Object.hasOwn(member,k)).map(k => [k,member[k]]));
    if (employeeAccountId) memberData.employeeAccountId = employeeAccountId;
    return {status:"OK", companyId, memberId, maxDevices, memberData, role, customToken};
  });
};
