const categories = ["sales","purchases","returns","vouchers","shifts","inventory","access","credit"];
const manager = m => m?.isActive === true && ["owner","admin"].includes(m.role);
function eligible(m, uid, category, actor, source) {
  if (m.isActive !== true) return false;
  if (manager(m)) return true;
  if (m.notificationPrefs?.[category] !== true) return false;
  const p = m.permissions || {};
  const own = !!actor && actor === uid;
  switch (category) {
    case "sales": return p.canViewOthersSales === true || (own && (p.canViewMySales || p.canOpenPOS) === true);
    case "purchases": return p.canAccessPurchases === true;
    case "returns": return source === "PURCHASE_RETURN" ? p.canAccessPurchases === true && p.canDoPurchaseReturn === true :
      source === "SALES_RETURN" && (p.canViewOthersSales === true || (own && p.canDoReturn === true));
    case "vouchers": return p.canManageAccounts === true || (own && (p.canCreateReceipt === true || p.canCreatePayment === true));
    case "shifts": return own || m.role === "accountant";
    case "inventory": return p.canAccessInventory === true;
    case "access": return own;
    case "credit": return p.canManageAccounts === true;
    default: return false;
  }
}
function quota(count) {
  if (!Number.isInteger(count) || count < 0 || count >= 3) return null;
  return count + 1;
}
module.exports = {categories, manager, eligible, quota};
