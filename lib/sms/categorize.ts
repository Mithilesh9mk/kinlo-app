import type { PaymentKind } from './types';

/**
 * Guesses a category from a payee name, on the phone, for Indian UPI payees:
 * small merchants ("Atithi Wage", "Gupta Pani", "Yadav Pan") as well as brands.
 *
 * Matching is on whole words of the name ("pan" matches "Yadav Pan", not
 * "Pankaj"). Only joined words and brand names (COMPOUND) may also be found
 * inside a longer word, so "vadapav" matches "Gupta VadaPav Centre" while
 * "tile" does not match "Shantilesh". Words that are also common surnames or
 * first names are left out on purpose; those payees stay uncategorized. Hindi and Marathi words appear in their common
 * English spellings. Unknown payees return null: the user picks in one tap and
 * Kinlo remembers the choice for that payee (see categoryFor in storeCore.ts).
 *
 * Category ids are the app's presets (food, travel, home, utilities) plus two
 * free-text names ("Medical", "Shopping"); categories are free text in the
 * database, so no migration is involved.
 */

export const MEDICAL = 'Medical';
export const SHOPPING = 'Shopping';

const RULES: Array<[string, string[]]> = [
  [MEDICAL, [
    'medical', 'medico', 'medicos', 'pharmacy', 'pharma', 'chemist', 'druggist', 'hospital', 'clinic', 'doctor',
    'diagnostic', 'pathology', 'dental', 'dentist', 'optical', 'opticals', 'nursing', 'medplus', 'netmeds',
    'pharmeasy', '1mg', 'labs', 'lab', 'health', 'arogya', 'aushadhi', 'ayurved', 'ayurvedic',
  ]],
  ['travel', [
    'uber', 'ola', 'rapido', 'irctc', 'redbus', 'railway', 'railways', 'petrol', 'petroleum', 'fuel', 'diesel',
    'cng', 'indianoil', 'bharatpetroleum', 'hppay', 'fastag', 'toll', 'makemytrip', 'goibibo', 'airlines',
    'indigo', 'airindia', 'cab', 'cabs', 'taxi', 'travels', 'travel', 'tours', 'bus', 'msrtc', 'rickshaw', 'parking',
    'auto', 'ticket', 'tickets', 'yatra', 'ixigo', 'abhibus',
  ]],
  ['utilities', [
    'electric', 'electricity', 'mseb', 'mahavitaran', 'bescom', 'tneb', 'power', 'water', 'gas', 'mahanagar', 'broadband',
    'airtel', 'jio', 'vodafone', 'bsnl', 'recharge', 'dth', 'tataplay', 'rent', 'billdesk', 'society', 'maintenance',
    'insurance', 'lic', 'municipal', 'wifi', 'fibernet', 'act',
  ]],
  [SHOPPING, [
    'amazon', 'flipkart', 'myntra', 'meesho', 'ajio', 'nykaa', 'shoppers', 'fashion', 'fashions', 'clothing', 'garments',
    'garment', 'cloth', 'clothes', 'textile', 'textiles', 'saree', 'sarees', 'shoes', 'footwear', 
    'electronics', 'retail', 'boutique', 'jewellers', 'jewelers', 'jewellery', 'bazaar', 'bazar', 'trends', 'lifestyle',
    'mall', 'gift', 'gifts', 'toys', 'books', 'stationery', 'stationers',
  ]],
  ['home', [
    'hardware', 'furniture', 'paints', 'paint', 'plumber', 'plumbing', 'electrical', 'electricals', 'laundry', 'drycleaners',
    'dryclean', 'carpenter', 'appliances', 'interiors', 'cement', 'tile', 'sanitary', 'housekeeping', 'pestcontrol',
    'urbancompany', 'urbanclap',
  ]],
  ['food', [
    // street food and snacks
    'wada', 'vada', 'wage', 'vadapav', 'wadapav', 'pav', 'bhaji', 'bhajji', 'bhajiwala', 'pani', 'panipuri',
    'golgappa', 'golgappe', 'poori', 'chaat', 'chat', 'sev', 'misal', 'usal', 'poha', 'jalebi', 'samosa',
    'kachori', 'bhel', 'bhelpuri', 'dabeli', 'sandwich', 'momo', 'momos', 'roll', 'rolls', 'paratha', 'dosa', 'idli',
    'udupi', 'tandoor', 'tadka', 'thali', 'biryani', 'pizza', 'burger', 'noodles', 'chinese', 'maggi',
    // paan, tea, drinks, sweets
    'paan', 'pan', 'pann', 'panwala', 'panshop', 'tapri', 'chai', 'tea', 'coffee', 'kaapi', 'juice', 'shake', 'lassi',
    'sharbat', 'icecream', 'kulfi', 'sweets', 'sweet', 'mithai', 'halwai', 'namkeen', 'farsan', 'snacks', 'snack',
    'bakery', 'bake', 'cake', 'cakes',
    // places that serve meals
    'atithi', 'hotel', 'restaurant', 'resto', 'cafe', 'canteen', 'mess', 'tiffin', 'dabba', 'bhojan', 'bhojnalay',
    'bhojanalay', 'khana', 'rasoi', 'kitchen', 'dhaba', 'eatery', 'annapurna', 'swad', 'swaad', 'zaika', 'zayka',
    'food', 'foods', 'dining', 
    // groceries and daily needs
    'kirana', 'grocery', 'groceries', 'provision', 'provisions', 'supermarket', 'mart', 'dairy', 'milk', 'dudh', 'sabji',
    'sabzi', 'vegetables', 'veg', 'fruits', 'fruit', 'bread', 'egg', 'eggs', 'chicken', 'mutton', 'fish', 'meat',
    // brands
    'swiggy', 'zomato', 'dominos', 'mcdonald', 'mcdonalds', 'kfc', 'starbucks', 'blinkit', 'zepto', 'bigbasket',
    'instamart', 'eatsure', 'faasos', 'haldiram', 'barbeque', 'subway', 'dunkin', 'chaayos',
  ]],
];

/** Joined words and brand names that are safe to find inside a longer word ("Gupta VadaPav Centre"). */
const COMPOUND = new Set([
  'vadapav', 'wadapav', 'panipuri', 'golgappa', 'golgappe', 'bhelpuri', 'icecream', 'bhojnalay', 'bhojanalay', 'panwala',
  'panshop', 'bhajiwala', 'swiggy', 'zomato', 'dominos', 'mcdonald', 'mcdonalds', 'starbucks', 'blinkit', 'zepto',
  'bigbasket', 'instamart', 'eatsure', 'faasos', 'haldiram', 'barbeque', 'chaayos', 'indianoil', 'bharatpetroleum',
  'hppay', 'fastag', 'makemytrip', 'goibibo', 'airindia', 'redbus', 'mahavitaran', 'billdesk', 'tataplay', 'flipkart',
  'myntra', 'meesho', 'nykaa', 'pharmeasy', 'netmeds', 'medplus', 'urbancompany', 'urbanclap', 'supermarket', 'restaurant',
]);

function words(payee: string): { tokens: Set<string>; compact: string } {
  const lower = payee.toLowerCase().replace(/@[a-z0-9]+$/i, ' ');
  const tokens = new Set(lower.split(/[^a-z0-9]+/).filter(Boolean));
  const compact = lower.replace(/[^a-z0-9]+/g, '');
  return { tokens, compact };
}

/** Category for a payee name, or null when nothing in the name says. */
export function classifyPayee(payee: string | null | undefined): string | null {
  if (!payee || !payee.trim()) return null;
  const { tokens, compact } = words(payee);
  for (const [category, keywords] of RULES) {
    for (const k of keywords) {
      if (tokens.has(k) || (COMPOUND.has(k) && compact.includes(k))) return category;
    }
  }
  return null;
}

export function suggestCategory(payee: string | null, kind: PaymentKind): string | null {
  if (kind === 'atm') return 'Cash';
  return classifyPayee(payee);
}
