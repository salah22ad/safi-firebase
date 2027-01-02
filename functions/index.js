const admin = require("firebase-admin");
admin.initializeApp();

const { resolveEmployeeLogin, assignEmployeeCode, saveEmployee } = require("./src/employeeAuth");
const { closeFiscalYear } = require("./src/fiscalYear");
const { reverseJournalEntry } = require("./src/journalReversal");

exports.resolveEmployeeLogin = resolveEmployeeLogin;
exports.assignEmployeeCode = assignEmployeeCode;
exports.closeFiscalYear = closeFiscalYear;
exports.reverseJournalEntry = reverseJournalEntry;
exports.saveEmployee = saveEmployee;

Object.assign(exports, require("./src/companyNotifications"));
Object.assign(exports, require("./src/periods"));
Object.assign(exports, require("./src/payroll"));
exports.decideDeviceRequest = require("./src/deviceRequests").decide;
Object.assign(exports, require("./src/costCenters"));
Object.assign(exports, require("./src/fixedAssets"));
exports.ledgerReview = require("./src/ledgerReviews").ledgerReview;
exports.revokeEmployeeDevice = require("./src/deviceRequests").revoke;
exports.partnerOpeningWindow = require("./src/openingWindow").partnerOpeningWindow;
exports.confirmBankStatement = require("./src/bank").confirmBankStatement;
exports.expenseSchedule = require("./src/expenseSchedules").expenseSchedule;
exports.transferStock = require("./src/warehouseTransfer").transferStock;
exports.teamCount = require("./src/teamCount").teamCount;
exports.expiredInventory = require("./src/expiredInventory").expiredInventory;
exports.requestCompanyDeletion = require("./src/companyDeletion").requestCompanyDeletion;
exports.processCompanyDeletions = require("./src/companyDeletion").processCompanyDeletions;
exports.saleApproval = require("./src/saleApproval").saleApproval;
exports.settleVoucher = require("./src/settleVoucher").settleVoucher;
exports.settleFiscalYear = require("./src/annualSettlement").settleFiscalYear;
exports.branchDesk=require("./src/branches").branchDesk;
exports.androidAppConfig=require("./src/appConfig").androidAppConfig;
