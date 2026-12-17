/** Reference data for an Indian D2C merchant. Fictional people, plausible patterns. */

export const CITIES: { city: string; state: string; weight: number }[] = [
  { city: "Bengaluru", state: "Karnataka", weight: 16 },
  { city: "Mumbai", state: "Maharashtra", weight: 15 },
  { city: "New Delhi", state: "Delhi", weight: 13 },
  { city: "Pune", state: "Maharashtra", weight: 8 },
  { city: "Hyderabad", state: "Telangana", weight: 9 },
  { city: "Chennai", state: "Tamil Nadu", weight: 8 },
  { city: "Gurugram", state: "Haryana", weight: 6 },
  { city: "Noida", state: "Uttar Pradesh", weight: 5 },
  { city: "Kolkata", state: "West Bengal", weight: 5 },
  { city: "Ahmedabad", state: "Gujarat", weight: 5 },
  { city: "Jaipur", state: "Rajasthan", weight: 3 },
  { city: "Kochi", state: "Kerala", weight: 2 },
  { city: "Lucknow", state: "Uttar Pradesh", weight: 2 },
  { city: "Indore", state: "Madhya Pradesh", weight: 2 },
  { city: "Chandigarh", state: "Chandigarh", weight: 1 },
];

export const FIRST = [
  "Aarav", "Vivaan", "Aditya", "Arjun", "Ishaan", "Kabir", "Reyansh", "Rohan", "Siddharth", "Karthik",
  "Ananya", "Diya", "Isha", "Kavya", "Meera", "Priya", "Riya", "Saanvi", "Tanvi", "Neha",
  "Rahul", "Vikram", "Nikhil", "Pranav", "Harsh", "Aditi", "Pooja", "Sneha", "Shreya", "Lakshmi",
  "Farhan", "Zoya", "Imran", "Ayesha", "Gurpreet", "Simran", "Joseph", "Anita", "Deepak", "Manoj",
];
export const LAST = [
  "Sharma", "Verma", "Iyer", "Nair", "Reddy", "Rao", "Patel", "Shah", "Mehta", "Gupta",
  "Singh", "Kapoor", "Malhotra", "Banerjee", "Chatterjee", "Das", "Menon", "Pillai", "Kulkarni", "Joshi",
  "Deshpande", "Bhat", "Khan", "Qureshi", "Fernandes", "D'Souza", "Agarwal", "Bansal", "Chopra", "Saxena",
];

export const BANKS = [
  { name: "HDFC", ifsc: "HDFC", upi: "okhdfcbank", weight: 24 },
  { name: "ICICI", ifsc: "ICIC", upi: "okicici", weight: 19 },
  { name: "SBI", ifsc: "SBIN", upi: "oksbi", weight: 22 },
  { name: "Axis", ifsc: "UTIB", upi: "okaxis", weight: 12 },
  { name: "Kotak", ifsc: "KKBK", upi: "kotak", weight: 9 },
  { name: "Yes Bank", ifsc: "YESB", upi: "yesbank", weight: 5 },
  { name: "IndusInd", ifsc: "INDB", upi: "indus", weight: 4 },
  { name: "PNB", ifsc: "PUNB", upi: "pnb", weight: 5 },
];

export const WALLETS = ["Paytm", "PhonePe", "Amazon Pay", "MobiKwik"];
export const NETWORKS = [
  { name: "VISA", weight: 46 },
  { name: "MASTERCARD", weight: 34 },
  { name: "RUPAY", weight: 20 },
];

/** Share of payments by method. */
export const METHOD_MIX = [
  { type: "UPI", weight: 58 },
  { type: "CARD", weight: 24 },
  { type: "NETBANKING", weight: 12 },
  { type: "WALLET", weight: 6 },
] as const;

/** Base failure probability per method, before hour-of-day and bank effects. */
export const BASE_FAILURE: Record<string, number> = {
  UPI: 0.012,
  CARD: 0.016,
  NETBANKING: 0.022,
  WALLET: 0.009,
};

export const FAILURE_REASONS: Record<string, string[]> = {
  UPI: ["Incorrect UPI PIN", "Payer bank unavailable", "Transaction timed out at NPCI", "Debit limit exceeded"],
  CARD: ["Insufficient funds", "3-D Secure authentication failed", "Card declined by issuer", "Do not honour"],
  NETBANKING: ["Bank server unavailable", "Customer cancelled on bank page", "Session expired at bank"],
  WALLET: ["Insufficient wallet balance", "Wallet KYC limit reached"],
};

/** Relative order volume by hour of day (IST): lunch and late-evening peaks. */
export const HOURLY = [
  0.25, 0.15, 0.1, 0.08, 0.08, 0.12, 0.3, 0.55, 0.8, 1.0, 1.15, 1.25,
  1.45, 1.4, 1.15, 1.05, 1.0, 1.05, 1.2, 1.4, 1.6, 1.7, 1.35, 0.7,
];

/** A home & living catalogue: what customers buy (weight = how often), with GST HSN codes for invoices. */
export const CATALOGUE = [
  { name: "Handloom cotton bedsheet (king)", price: 2_499, hsn: "6302", weight: 14 },
  { name: "Terracotta planter set", price: 1_299, hsn: "6912", weight: 14 },
  { name: "Brass diya pair", price: 950, hsn: "7418", weight: 16 },
  { name: "Jaipur block-print cushion covers", price: 1_450, hsn: "6304", weight: 14 },
  { name: "Teak wood side table", price: 8_400, hsn: "9403", weight: 3 },
  { name: "Copper water bottle", price: 1_100, hsn: "7418", weight: 14 },
  { name: "Dhurrie rug 5x7", price: 6_250, hsn: "5702", weight: 4 },
  { name: "Ceramic dinner set (16 pc)", price: 4_250, hsn: "6911", weight: 8 },
  { name: "Sheesham bookshelf", price: 12_500, hsn: "9403", weight: 2 },
  { name: "Mango wood serving board", price: 1_850, hsn: "4419", weight: 10 },
  { name: "Recliner armchair", price: 18_000, hsn: "9401", weight: 1 },
  { name: "Festive gift hamper", price: 3_100, hsn: "2106", weight: 10 },
];

export const PAYOUT_PURPOSES = ["vendor_payment", "refund", "salary", "cashback", "payout"];
export const VENDORS = [
  "Kalamkari Textiles LLP", "Moradabad Brassworks", "Channapatna Toys Co-op", "Bluedart Express",
  "Delhivery Ltd", "Saharanpur Woodcraft", "Khurja Pottery House", "Packwell Corrugators",
];

export const PLANS = [
  { id: "plan_starter_m", name: "Starter", amount: 49_900, cycle: "MONTHLY" },
  { id: "plan_growth_m", name: "Growth", amount: 1_49_900, cycle: "MONTHLY" },
  { id: "plan_scale_m", name: "Scale", amount: 4_99_900, cycle: "MONTHLY" },
  { id: "plan_enterprise_y", name: "Enterprise", amount: 1_49_99_900, cycle: "YEARLY" },
] as const;

export const WEBHOOK_EVENTS = [
  "payment.authorized", "payment.captured", "payment.failed", "refund.processed",
  "payout.processed", "payout.failed", "invoice.paid", "subscription.charged",
];
