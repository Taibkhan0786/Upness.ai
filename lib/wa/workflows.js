// One engine, a different workflow per business type. Everything here is data: owners can edit most of it in the dashboard.
const BASE_TEMPLATES = {
  greeting: 'Namaste{name_part}! 👋 Welcome to {business}. How can we help you today?',
  confirm: '✅ Confirmed!\n{service}\n📅 {date} at {time}\n{address}We will remind you before your visit.',
  pay_request: '💳 Please pay ₹{amount} {purpose}:\n{link}',
  paid: '✅ Payment of ₹{amount} received. Thank you! 🙏',
  reminder: '⏰ Reminder from {business}: your {label} is {when} - {date} at {time}.\nReply MENU to reschedule or cancel.',
  cancelled: 'Your booking for {date} at {time} has been cancelled. Reply MENU to book again.',
  noshow: 'We missed you today at {business}. Reply MENU to book a new slot.',
  completed: 'Thank you for visiting {business}! 🙏',
  rx: '📝 Your {rx_label} from {business}:\n\n{prescription}',
  followup: 'Hi{name_part}, how are you doing after your visit to {business}? Reply MENU if you would like to book again.',
  order_confirmed: '✅ Order #{id} confirmed!\n{items}\nTotal: ₹{amount}\nWe will keep you updated.',
  order_preparing: '👨‍🍳 Order #{id} is being prepared.',
  order_ready: '🎉 Order #{id} is ready!',
  order_completed: 'Thank you for ordering from {business}! 🙏 We would love your feedback.'
};

const T = {
  clinic: {
    kinds: ['appointment'], label: 'appointment', rx_label: 'prescription', menu_book: 'Book appointment',
    hours: { start: '10:00', end: '19:00' }, break: { start: '13:00', end: '14:00' }, days: [1, 2, 3, 4, 5, 6], slot_minutes: 20, capacity: 1,
    services: [{ name: 'General consultation', price: 500, minutes: 20 }, { name: 'Follow-up visit', price: 300, minutes: 20 }, { name: 'Dental check-up', price: 700, minutes: 30 }],
    pay_timing: 'after', advance_pct: 0, followup_hours: 72, reminders: [1440, 120],
    templates: { followup: 'Hi{name_part}, how are you feeling after your visit to {business}? If symptoms continue, reply MENU to book a follow-up.', completed: 'Thank you for visiting {business}. Take care! 🙏' }
  },
  salon: {
    kinds: ['appointment'], label: 'appointment', rx_label: 'aftercare tips', menu_book: 'Book appointment',
    hours: { start: '10:00', end: '20:00' }, days: [1, 2, 3, 4, 5, 6, 7], slot_minutes: 30, capacity: 2,
    services: [{ name: 'Haircut and styling', price: 500, minutes: 45 }, { name: 'Facial', price: 1200, minutes: 60 }, { name: 'Bridal consultation', price: 0, minutes: 30 }],
    pay_timing: 'before', advance_pct: 20, hold_minutes: 120, followup_hours: 336, reminders: [1440, 120],
    templates: { followup: 'Hi{name_part}! It has been a while since your visit to {business}. Ready for your next appointment? Reply MENU to book.' }
  },
  restaurant: {
    kinds: ['order', 'appointment'], service_prompt: 'For how many people?', label: 'table booking', rx_label: 'receipt', menu_book: 'Book a table', menu_order: 'Order food',
    hours: { start: '12:00', end: '22:30' }, days: [1, 2, 3, 4, 5, 6, 7], slot_minutes: 30, capacity: 5,
    services: [{ name: '1-2 people' }, { name: '3-4 people' }, { name: '5-6 people' }, { name: '7+ people' }],
    catalog: [{ name: 'Paneer Tikka', price: 260 }, { name: 'Butter Naan', price: 50 }, { name: 'Dal Makhani', price: 220 }],
    pay_timing: 'none', advance_pct: 0, order_pay: 'online', followup_hours: 3, reminders: [120],
    templates: { followup: 'Hi{name_part}, hope you enjoyed your meal at {business}! 😊 Reply with a rating from 1 to 5 or any feedback.', confirm: '✅ Table booked!\nParty: {service}\n📅 {date} at {time}\n{address}See you soon!' }
  },
  gym: {
    kinds: ['appointment'], label: 'free trial', rx_label: 'plan', menu_book: 'Book free trial',
    hours: { start: '06:00', end: '21:00' }, days: [1, 2, 3, 4, 5, 6], slot_minutes: 30, capacity: 4,
    services: [{ name: 'Free trial session', price: 0 }, { name: 'Membership enquiry call', price: 0 }, { name: 'Personal training demo', price: 0 }],
    pay_timing: 'none', advance_pct: 0, followup_hours: 168, reminders: [1440, 120],
    templates: { followup: 'Hi{name_part}! 💪 How was your trial at {business}? Reply MENU to book again or ask about membership plans.' }
  },
  retail: {
    kinds: ['order'], label: 'order', rx_label: 'invoice', menu_order: 'Place an order',
    hours: { start: '10:00', end: '21:00' }, days: [1, 2, 3, 4, 5, 6, 7], slot_minutes: 30, capacity: 1, services: [],
    catalog: [{ name: 'Sample product A', price: 499 }, { name: 'Sample product B', price: 899 }],
    pay_timing: 'none', advance_pct: 0, order_pay: 'online', followup_hours: 72, reminders: [],
    templates: { followup: 'Hi{name_part}, how do you like your purchase from {business}? Reply with feedback or MENU to order again.' }
  },
  real_estate: {
    kinds: ['appointment'], label: 'site visit', rx_label: 'details', menu_book: 'Book a site visit',
    hours: { start: '10:00', end: '18:30' }, days: [1, 2, 3, 4, 5, 6, 7], slot_minutes: 60, capacity: 2,
    services: [{ name: 'Site visit' }, { name: 'Office consultation' }, { name: 'Video call walkthrough' }],
    pay_timing: 'none', advance_pct: 0, followup_hours: 48, reminders: [1440, 120],
    templates: { followup: 'Hi{name_part}, thank you for visiting with {business}. Any questions on the property? Reply MENU to book another visit.' }
  },
  education: {
    kinds: ['appointment'], label: 'demo class', rx_label: 'notes', menu_book: 'Book demo class',
    hours: { start: '09:00', end: '20:00' }, days: [1, 2, 3, 4, 5, 6], slot_minutes: 45, capacity: 3,
    services: [{ name: 'Free demo class' }, { name: 'Counselling call' }],
    pay_timing: 'none', advance_pct: 0, followup_hours: 48, reminders: [1440, 120],
    templates: { followup: 'Hi{name_part}, how was the demo class at {business}? Reply MENU to book a counselling call or ask about admission.' }
  },
  services: {
    kinds: ['appointment'], label: 'booking', rx_label: 'job summary', menu_book: 'Book a service',
    hours: { start: '09:00', end: '19:00' }, days: [1, 2, 3, 4, 5, 6], slot_minutes: 60, capacity: 2,
    services: [{ name: 'Inspection and quote', price: 0 }, { name: 'Standard service', price: 500 }],
    pay_timing: 'after', advance_pct: 0, followup_hours: 24, reminders: [1440, 120],
    templates: { followup: 'Hi{name_part}, was everything fine with the service from {business}? Reply MENU if you need anything else.' }
  },
  other: {
    kinds: ['appointment'], label: 'booking', rx_label: 'details', menu_book: 'Book now',
    hours: { start: '10:00', end: '19:00' }, days: [1, 2, 3, 4, 5, 6], slot_minutes: 30, capacity: 1,
    services: [{ name: 'Consultation' }], pay_timing: 'none', advance_pct: 0, followup_hours: 48, reminders: [1440, 120], templates: {}
  }
};

const GLOBAL = { service_prompt: 'What would you like to book?', enabled: false, lead_minutes: 60, hold_minutes: 120, auto_confirm: true, address: '', order_pay: 'online', menu_order: 'Place an order', menu_book: 'Book now', break: { start: '', end: '' } };

// Effective workflow = global defaults < type defaults < what the owner saved.
function effective(biz) {
  const t = T[biz.type] || T.other, saved = biz.workflow || {};
  const wf = { ...GLOBAL, ...t, ...saved, hours: { ...t.hours, ...(saved.hours || {}) }, break: { ...GLOBAL.break, ...(t.break || {}), ...(saved.break || {}) } };
  wf.templates = { ...BASE_TEMPLATES, ...(t.templates || {}), ...(saved.templates || {}) };
  wf.kinds = t.kinds;
  for (const k of ['services', 'catalog']) if (!Array.isArray(wf[k])) wf[k] = [];
  wf.days = (wf.days || []).map(Number).filter(d => d >= 1 && d <= 7);
  wf.reminders = (wf.reminders || []).map(Number).filter(n => n > 0 && n <= 10080);
  return wf;
}
const fill = (tpl, v) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

module.exports = { T, BASE_TEMPLATES, GLOBAL, effective, fill };
