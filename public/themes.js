// Each business type gets its own look, wording and daily playbook ("workspace OS").
const F = (...f) => 'https://fonts.googleapis.com/css2?' + f.map(x => 'family=' + x).join('&') + '&display=swap';
const THEMES = {
  salon: {
    fonts: F('Playfair+Display:wght@600;700', 'DM+Sans:wght@400;500;600'), h: "'Playfair Display',serif", b: "'DM Sans',sans-serif",
    v: { paper: '#fbf2f1', card: '#ffffff', ink: '#3a2230', mute: '#85666f', line: '#efd9dc', blue: '#c2477a', 'blue-d': '#a3355f', soft: '#f8e6e8', soft2: '#f6dfe3', 'soft-ink': '#7a3550', tint: '#fbe8ef', rail: '#3a2230', railtext: '#e8cfd6', railhover: '#52303f', railline: '#6a4152', pulse: 'linear-gradient(120deg,#3a2230,#c2477a)', r: '22px', rs: '14px', btnr: '99px', hw: '700' },
    emoji: '💇', greet: 'Your salon desk', vocab: { leads: 'Enquiries', lead: 'enquiry', orders: 'Appointments', marketing: 'Reels', audience: 'Followers' }, icons: { leads: '💌', orders: '📅', marketing: '🎞️' },
    ph: { items: 'Bridal makeup, Sat 11am', notes: 'Service wanted, date, occasion', source: 'Instagram DM / walk-in', amount: 'Bill (₹)' },
    ideas: ['Before and after transformation', 'Bridal look of the week', 'Hair care myth vs fact', 'Festive combo offer'],
    playbook: [{ t: 'Post a before/after reel', tab: 'marketing', idea: 'Before and after transformation reel' }, { t: 'Reply to new enquiries', tab: 'leads' }, { t: 'Plan festive and bridal season offers', tab: 'research', topic: 'bridal and festive season offers' }, { t: 'Confirm tomorrow\'s appointments', tab: 'orders' }]
  },
  restaurant: {
    fonts: F('Fraunces:wght@600;700', 'Work+Sans:wght@400;500;600'), h: "'Fraunces',serif", b: "'Work Sans',sans-serif",
    v: { paper: '#f6f1ea', card: '#ffffff', ink: '#231815', mute: '#756559', line: '#e6dccf', blue: '#d3361b', 'blue-d': '#b02a13', gold: '#f2a900', soft: '#f1e8dc', soft2: '#f0e3d2', 'soft-ink': '#6b4a2b', tint: '#fdebe6', rail: '#231815', railtext: '#e6d9cc', railhover: '#3a2a24', railline: '#52403a', pulse: 'linear-gradient(120deg,#231815,#d3361b)', r: '12px', rs: '8px', btnr: '8px', hw: '700' },
    emoji: '🍽️', greet: 'Kitchen is open', vocab: { leads: 'Guests', lead: 'guest', orders: 'Orders and tables', marketing: 'Food reels', audience: 'Followers' }, icons: { leads: '🙋', orders: '🧾', marketing: '🍜' },
    ph: { items: 'Table for 4 at 8pm / 2 thalis', notes: 'Party size, occasion, dietary needs', source: 'Google Maps / Instagram / Zomato', amount: 'Bill (₹)' },
    ideas: ['Signature dish close-up', 'Kitchen behind the scenes', 'Weekend special offer', 'Customer reaction to our best seller'],
    playbook: [{ t: 'Post today\'s special', tab: 'marketing', idea: 'Today\'s special dish reel' }, { t: 'Check pending orders and tables', tab: 'orders' }, { t: 'Find weekend offer ideas', tab: 'research', topic: 'weekend dining offers' }, { t: 'Follow up guests who asked about bookings', tab: 'leads' }]
  },
  clinic: {
    fonts: F('Manrope:wght@600;700;800', 'Nunito+Sans:wght@400;600;700'), h: "'Manrope',sans-serif", b: "'Nunito Sans',sans-serif",
    v: { paper: '#f1f8f9', card: '#ffffff', ink: '#0c2b36', mute: '#5a7782', line: '#d5e6ea', blue: '#0b8a96', 'blue-d': '#086f79', soft: '#e6f2f4', soft2: '#d9ecef', 'soft-ink': '#0f5560', tint: '#e0f3f5', rail: '#ffffff', railtext: '#3d5a66', railink: '#0c2b36', railhover: '#e6f2f4', railline: '#d5e6ea', pulse: 'linear-gradient(120deg,#0b8a96,#0e5c7a)', r: '10px', rs: '8px', btnr: '8px', hw: '800' },
    emoji: '🩺', greet: 'Clinic front desk', vocab: { leads: 'Patient enquiries', lead: 'patient', orders: 'Appointments', marketing: 'Health videos', audience: 'Followers' }, icons: { leads: '🧑‍⚕️', orders: '🗓️', marketing: '🎥' },
    ph: { items: 'Consultation, Dr. name, 5pm', notes: 'Concern, preferred time', source: 'Google search / referral', amount: 'Fee (₹)' },
    ideas: ['Health myth vs fact', 'What to expect in your first visit', 'Seasonal health tip', 'Meet the doctor'],
    playbook: [{ t: 'Reply to new patient enquiries', tab: 'leads' }, { t: 'Send appointment links and fees', tab: 'orders' }, { t: 'Post a health myth vs fact video', tab: 'marketing', idea: 'Health myth vs fact' }, { t: 'Research seasonal health topics', tab: 'research', topic: 'seasonal health awareness topics' }]
  },
  cafe: {
    fonts: F('Caveat:wght@600;700', 'Karla:wght@400;500;700'), h: "'Caveat',cursive", b: "'Karla',sans-serif",
    v: { paper: '#fbf6ef', card: '#fffdf9', ink: '#2d1f14', mute: '#8a7460', line: '#e9dbc8', blue: '#b45309', 'blue-d': '#92400e', soft: '#f6ead9', soft2: '#f2e3cd', 'soft-ink': '#7c4a12', tint: '#fdf3e3', rail: '#2d1f14', railtext: '#e8d9c5', railhover: '#463122', railline: '#5e4633', pulse: 'linear-gradient(120deg,#2d1f14,#b45309)', r: '20px', rs: '12px', btnr: '12px', hw: '700' },
    emoji: '☕', greet: 'Cafe counter', vocab: { leads: 'Guest enquiries', lead: 'guest', orders: 'Orders & tables', marketing: 'Cafe reels', audience: 'Followers' }, icons: { leads: '🙋', orders: '🧾', marketing: '🥐' },
    ph: { items: '2 cappuccino + 1 cheesecake', notes: 'Table size, orders, dietary needs', source: 'Google Maps / Instagram / walk-in', amount: 'Bill (₹)' },
    ideas: ['Signature brew close-up', 'Cafe ambience walk-through', 'New menu item launch', 'Customer enjoying their favourite'],
    playbook: [{ t: 'Post today\'s special', tab: 'marketing', idea: 'Today\'s special brew or bake' }, { t: 'Check table bookings for today', tab: 'orders' }, { t: 'Follow up guest enquiries', tab: 'leads' }, { t: 'Find trending cafe content', tab: 'research', topic: 'cafe content trends' }]
  },
  hospital: {
    fonts: F('IBM+Plex+Sans:wght@600;700', 'IBM+Plex+Sans:wght@400;500'), h: "'IBM Plex Sans',sans-serif", b: "'IBM Plex Sans',sans-serif",
    v: { paper: '#f2f6fa', card: '#ffffff', ink: '#12253d', mute: '#5b7089', line: '#d3dfec', blue: '#1d6fb8', 'blue-d': '#155a96', soft: '#e5eef7', soft2: '#dbe8f4', 'soft-ink': '#124c7d', tint: '#e3effa', rail: '#12253d', railtext: '#c8d8ea', railink: '#fff', railhover: '#1c3452', railline: '#2e4a6e', pulse: 'linear-gradient(120deg,#12253d,#1d6fb8)', r: '6px', rs: '4px', btnr: '4px', hw: '700' },
    emoji: '🏥', greet: 'Hospital front desk', vocab: { leads: 'Patient enquiries', lead: 'patient', orders: 'Appointments', marketing: 'Health videos', audience: 'Followers' }, icons: { leads: '🧑‍⚕️', orders: '🗓️', marketing: '🏥' },
    ph: { items: 'Cardiology OPD, Dr. Mehta, 11am', notes: 'Department, doctor, preferred time', source: 'Google / referral / ambulance', amount: 'Fee (₹)' },
    ideas: ['Department explainer in 40 seconds', 'Patient success story', 'Emergency awareness reel', 'Health checkup camp announcement'],
    playbook: [{ t: 'Reply to patient enquiries', tab: 'leads' }, { t: 'Confirm today\'s OPD appointments', tab: 'orders' }, { t: 'Post a health awareness video', tab: 'marketing', idea: 'Emergency awareness reel' }, { t: 'Research health awareness days', tab: 'research', topic: 'health awareness days this month' }]
  },
  gym: {
    fonts: F('Barlow+Condensed:wght@600;700;800', 'Barlow:wght@400;500;600'), h: "'Barlow Condensed',sans-serif", b: "'Barlow',sans-serif",
    v: { paper: '#0d0f13', card: '#161a21', ink: '#eef1f5', mute: '#98a3b3', line: '#272d38', blue: '#c6ff00', 'blue-d': '#aee000', soft: '#1e232c', soft2: '#252b36', 'soft-ink': '#c9d1de', tint: '#1d2810', onblue: '#0d0f13', rail: '#08090c', railtext: '#aeb7c4', railink: '#c6ff00', railhover: '#171b22', railline: '#272d38', pulse: 'linear-gradient(120deg,#161a21,#2a3a00)', r: '6px', rs: '4px', btnr: '4px', ht: 'uppercase', hw: '800', rose: '#ff5d63', mint: '#37d48a' },
    emoji: '🏋️', greet: 'Gym floor', vocab: { leads: 'Member leads', lead: 'lead', orders: 'Memberships', marketing: 'Fitness reels', audience: 'Followers' }, icons: { leads: '💪', orders: '🎟️', marketing: '🔥' },
    ph: { items: '3-month plan, personal training', notes: 'Goal, preferred batch', source: 'Instagram / walk-in / referral', amount: 'Fee (₹)' },
    ideas: ['Member transformation story', '30-second workout tip', 'Diet myth busted', 'Trainer spotlight'],
    playbook: [{ t: 'Call new member leads', tab: 'leads' }, { t: 'Post a transformation reel', tab: 'marketing', idea: 'Member transformation story' }, { t: 'Send renewal links', tab: 'orders' }, { t: 'Plan a new-year or summer offer', tab: 'research', topic: 'gym membership offers' }]
  },
  retail: {
    fonts: F('Sora:wght@600;700', 'Inter:wght@400;500;600'), h: "'Sora',sans-serif", b: "'Inter',sans-serif",
    v: { paper: '#f5f3ff', card: '#ffffff', ink: '#1a1533', mute: '#6a6585', line: '#e2ddf5', blue: '#6c3bff', 'blue-d': '#5528d6', soft: '#ede9fb', soft2: '#e5dffa', 'soft-ink': '#4a2fb0', tint: '#efeaff', rail: '#1a1533', railtext: '#d4cff0', railhover: '#2c2550', railline: '#3d3470', pulse: 'linear-gradient(120deg,#1a1533,#6c3bff)', r: '16px', rs: '10px', btnr: '10px', hw: '700' },
    emoji: '🛍️', greet: 'Your shop counter', vocab: { leads: 'Customers', lead: 'customer', orders: 'Orders', marketing: 'Product reels', audience: 'Followers' }, icons: { leads: '🛒', orders: '📦', marketing: '🎬' },
    ph: { items: '2 kurtis (M), COD', notes: 'Product interest, size', source: 'Instagram / WhatsApp', amount: 'Order value (₹)' },
    ideas: ['New arrival unboxing', 'How to style this product', 'Customer review spotlight', 'Limited-time offer'],
    playbook: [{ t: 'Post a new-arrival reel', tab: 'marketing', idea: 'New arrival showcase' }, { t: 'Send payment links for open orders', tab: 'orders' }, { t: 'Answer customer enquiries', tab: 'leads' }, { t: 'Find trending products and hooks', tab: 'research', topic: 'trending products this season' }]
  },
  real_estate: {
    fonts: F('Libre+Baskerville:wght@400;700', 'Source+Sans+3:wght@400;600'), h: "'Libre Baskerville',serif", b: "'Source Sans 3',sans-serif",
    v: { paper: '#f3f3ef', card: '#ffffff', ink: '#14213d', mute: '#5d6578', line: '#dcdcd2', blue: '#a97b2c', 'blue-d': '#8a6220', soft: '#ececE4', soft2: '#e6e2d3', 'soft-ink': '#6b5320', tint: '#f6efde', rail: '#14213d', railtext: '#c9cfdd', railhover: '#1f3159', railline: '#2f4272', pulse: 'linear-gradient(120deg,#14213d,#2f4272)', r: '4px', rs: '2px', btnr: '2px', hw: '700' },
    emoji: '🏠', greet: 'Sales desk', vocab: { leads: 'Buyer leads', lead: 'buyer', orders: 'Visits and bookings', marketing: 'Property videos', audience: 'Followers' }, icons: { leads: '🤝', orders: '🔑', marketing: '🎥' },
    ph: { items: '3BHK site visit, Sat 4pm', notes: 'Budget, location, timeline', source: 'Facebook / portal / referral', amount: 'Token amount (₹)' },
    ideas: ['Property walkthrough', 'Locality guide in 30 seconds', 'First-time buyer mistakes', 'Investor FAQ'],
    playbook: [{ t: 'Call hot buyer leads', tab: 'leads' }, { t: 'Post a property walkthrough', tab: 'marketing', idea: 'Property walkthrough' }, { t: 'Schedule site visits', tab: 'orders' }, { t: 'Research locality price trends', tab: 'research', topic: 'locality property price trends' }]
  },
  education: {
    fonts: F('Poppins:wght@600;700', 'Nunito:wght@400;600;700'), h: "'Poppins',sans-serif", b: "'Nunito',sans-serif",
    v: { paper: '#f2f5ff', card: '#ffffff', ink: '#16204a', mute: '#5f6b95', line: '#dbe2fa', blue: '#3d5afe', 'blue-d': '#2740d8', gold: '#ffb300', soft: '#e8edff', soft2: '#dfe6ff', 'soft-ink': '#2a3c9e', tint: '#e8edff', rail: '#16204a', railtext: '#ccd5f5', railhover: '#243372', railline: '#344596', pulse: 'linear-gradient(120deg,#3d5afe,#16204a)', r: '18px', rs: '12px', btnr: '12px', hw: '700' },
    emoji: '🎓', greet: 'Admissions desk', vocab: { leads: 'Student enquiries', lead: 'student', orders: 'Admissions', marketing: 'Study shorts', audience: 'Followers' }, icons: { leads: '🙋', orders: '🎒', marketing: '📚' },
    ph: { items: 'JEE batch, 2-year course', notes: 'Class, subject, parent contact', source: 'YouTube / Instagram / referral', amount: 'Fee (₹)' },
    ideas: ['One study trick in 30 seconds', 'Result story of a student', 'Doubt solved in a minute', 'Course preview'],
    playbook: [{ t: 'Call new student enquiries', tab: 'leads' }, { t: 'Post a study trick short', tab: 'marketing', idea: 'One study trick in 30 seconds' }, { t: 'Send fee instalment links', tab: 'orders' }, { t: 'Research exam-season topics', tab: 'research', topic: 'exam season content ideas' }]
  },
  services: {
    fonts: F('Archivo:wght@600;700;800'), h: "'Archivo',sans-serif", b: "'Archivo',sans-serif",
    v: { paper: '#f3f4f6', card: '#ffffff', ink: '#1f2933', mute: '#616e7c', line: '#dde1e6', blue: '#f06a12', 'blue-d': '#d1560a', soft: '#e9ecef', soft2: '#e3e6ea', 'soft-ink': '#3e4c59', tint: '#fff0e5', rail: '#1f2933', railtext: '#cbd2d9', railhover: '#323f4b', railline: '#52606d', pulse: 'linear-gradient(120deg,#1f2933,#f06a12)', r: '8px', rs: '6px', btnr: '6px', hw: '800' },
    emoji: '🔧', greet: 'Jobs board', vocab: { leads: 'Job enquiries', lead: 'enquiry', orders: 'Bookings', marketing: 'Work showcases', audience: 'Followers' }, icons: { leads: '📞', orders: '🛠️', marketing: '📸' },
    ph: { items: 'AC service, Sat 10am', notes: 'Problem, address area', source: 'Google Maps / referral', amount: 'Quote (₹)' },
    ideas: ['Before and after of a job', 'Common problem and quick fix', 'Our pricing explained', 'Customer review'],
    playbook: [{ t: 'Call new job enquiries', tab: 'leads' }, { t: 'Post a before/after job', tab: 'marketing', idea: 'Before and after of a job' }, { t: 'Confirm today\'s bookings', tab: 'orders' }, { t: 'Research what customers search for', tab: 'research', topic: 'what customers search for locally' }]
  },
  other: {
    fonts: F('Bricolage+Grotesque:wght@600;700;800', 'Instrument+Sans:wght@400;500;600'), h: "'Bricolage Grotesque',system-ui,sans-serif", b: "'Instrument Sans',system-ui,sans-serif", v: {},
    emoji: '✨', greet: 'Your business desk', vocab: { leads: 'Leads', lead: 'lead', orders: 'Orders', marketing: 'Marketing', audience: 'Followers' }, icons: { leads: '🎯', orders: '🧾', marketing: '🎬' },
    ph: { items: 'What did they order or book?', notes: 'What do they need?', source: 'Instagram, walk-in...', amount: 'Amount (₹)' },
    ideas: ['Behind the scenes', 'Customer story', 'Tip from the owner', 'Current offer'],
    playbook: [{ t: 'Follow up new leads', tab: 'leads' }, { t: 'Post a short video', tab: 'marketing', idea: 'Behind the scenes' }, { t: 'Check orders and payments', tab: 'orders' }, { t: 'Run market research', tab: 'research' }]
  }
};
const ALL_VARS = ['paper', 'card', 'ink', 'mute', 'line', 'blue', 'blue-d', 'gold', 'rose', 'mint', 'soft', 'soft2', 'soft-ink', 'tint', 'onblue', 'rail', 'railtext', 'railink', 'railhover', 'railline', 'pulse', 'r', 'rs', 'btnr', 'ht', 'hw'];
function applyTheme(key) {
  const t = THEMES[key] || THEMES.other, root = document.documentElement.style;
  ALL_VARS.forEach(k => root.removeProperty('--' + k));
  Object.entries(t.v).forEach(([k, v]) => root.setProperty('--' + k, v));
  root.setProperty('--h', t.h); root.setProperty('--b', t.b);
  document.documentElement.dataset.theme = THEMES[key] ? key : 'other';
  let l = document.getElementById('theme-font');
  if (!l) { l = document.createElement('link'); l.id = 'theme-font'; l.rel = 'stylesheet'; document.head.append(l); }
  if (l.href !== t.fonts) l.href = t.fonts;
  let m = document.querySelector('meta[name=theme-color]');
  if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.append(m); }
  m.content = t.v.rail || '#0f1b2d';
}
