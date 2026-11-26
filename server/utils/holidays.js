// Comprehensive Year-Aware Indian Public & National Holidays Generator

const YEAR_MAPPINGS = {
  2024: [
    { date: '2024-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2024-01-15', name: 'Makar Sankranti / Pongal', type: 'Regional / Public Holiday' },
    { date: '2024-01-26', name: 'Republic Day', type: 'National Holiday' },
    { date: '2024-03-08', name: 'Maha Shivaratri', type: 'Public Holiday' },
    { date: '2024-03-25', name: 'Holi', type: 'Public Holiday' },
    { date: '2024-03-29', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2024-04-11', name: 'Eid-ul-Fitr', type: 'Public Holiday' },
    { date: '2024-04-14', name: 'Dr. Ambedkar Jayanti', type: 'Public Holiday' },
    { date: '2024-04-17', name: 'Ram Navami', type: 'Public Holiday' },
    { date: '2024-04-21', name: 'Mahavir Jayanti', type: 'Public Holiday' },
    { date: '2024-05-01', name: 'May Day / Maharashtra Day', type: 'Public Holiday' },
    { date: '2024-05-23', name: 'Buddha Purnima', type: 'Public Holiday' },
    { date: '2024-06-17', name: 'Bakrid / Eid al-Adha', type: 'Public Holiday' },
    { date: '2024-07-17', name: 'Muharram', type: 'Public Holiday' },
    { date: '2024-08-15', name: 'Independence Day', type: 'National Holiday' },
    { date: '2024-08-19', name: 'Raksha Bandhan', type: 'Public Holiday' },
    { date: '2024-08-26', name: 'Janmashtami', type: 'Public Holiday' },
    { date: '2024-09-07', name: 'Ganesh Chaturthi', type: 'Public Holiday' },
    { date: '2024-09-16', name: 'Milad un-Nabi', type: 'Public Holiday' },
    { date: '2024-10-02', name: 'Mahatma Gandhi Jayanti', type: 'National Holiday' },
    { date: '2024-10-12', name: 'Dussehra (Vijaya Dashami)', type: 'Public Holiday' },
    { date: '2024-10-31', name: 'Diwali (Deepavali)', type: 'Public Holiday' },
    { date: '2024-11-01', name: 'Govardhan Puja', type: 'Public Holiday' },
    { date: '2024-11-15', name: 'Guru Nanak Jayanti', type: 'Public Holiday' },
    { date: '2024-12-25', name: 'Christmas Day', type: 'Public Holiday' }
  ],
  2025: [
    { date: '2025-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2025-01-14', name: 'Makar Sankranti / Pongal', type: 'Regional / Public Holiday' },
    { date: '2025-01-26', name: 'Republic Day', type: 'National Holiday' },
    { date: '2025-02-26', name: 'Maha Shivaratri', type: 'Public Holiday' },
    { date: '2025-03-14', name: 'Holi', type: 'Public Holiday' },
    { date: '2025-03-31', name: 'Eid-ul-Fitr', type: 'Public Holiday' },
    { date: '2025-04-10', name: 'Mahavir Jayanti', type: 'Public Holiday' },
    { date: '2025-04-14', name: 'Dr. Ambedkar Jayanti', type: 'Public Holiday' },
    { date: '2025-04-18', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2025-05-01', name: 'May Day / Labour Day', type: 'Public Holiday' },
    { date: '2025-05-12', name: 'Buddha Purnima', type: 'Public Holiday' },
    { date: '2025-06-07', name: 'Bakrid / Eid al-Adha', type: 'Public Holiday' },
    { date: '2025-07-06', name: 'Muharram', type: 'Public Holiday' },
    { date: '2025-08-15', name: 'Independence Day', type: 'National Holiday' },
    { date: '2025-08-16', name: 'Janmashtami', type: 'Public Holiday' },
    { date: '2025-08-27', name: 'Ganesh Chaturthi', type: 'Public Holiday' },
    { date: '2025-09-05', name: 'Milad un-Nabi', type: 'Public Holiday' },
    { date: '2025-10-02', name: 'Mahatma Gandhi Jayanti', type: 'National Holiday' },
    { date: '2025-10-02', name: 'Dussehra (Vijaya Dashami)', type: 'Public Holiday' },
    { date: '2025-10-20', name: 'Diwali (Deepavali)', type: 'Public Holiday' },
    { date: '2025-11-05', name: 'Guru Nanak Jayanti', type: 'Public Holiday' },
    { date: '2025-12-25', name: 'Christmas Day', type: 'Public Holiday' }
  ],
  2026: [
    { date: '2026-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2026-01-14', name: 'Makar Sankranti / Pongal', type: 'Regional / Public Holiday' },
    { date: '2026-01-26', name: 'Republic Day', type: 'National Holiday' },
    { date: '2026-02-15', name: 'Maha Shivaratri', type: 'Public Holiday' },
    { date: '2026-03-03', name: 'Holi', type: 'Public Holiday' },
    { date: '2026-03-20', name: 'Eid-ul-Fitr', type: 'Public Holiday' },
    { date: '2026-04-03', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2026-04-14', name: 'Dr. Ambedkar Jayanti', type: 'Public Holiday' },
    { date: '2026-05-01', name: 'May Day / Labour Day', type: 'Public Holiday' },
    { date: '2026-05-27', name: 'Bakrid / Eid al-Adha', type: 'Public Holiday' },
    { date: '2026-06-25', name: 'Muharram', type: 'Public Holiday' },
    { date: '2026-08-15', name: 'Independence Day', type: 'National Holiday' },
    { date: '2026-09-04', name: 'Janmashtami', type: 'Public Holiday' },
    { date: '2026-09-14', name: 'Ganesh Chaturthi', type: 'Public Holiday' },
    { date: '2026-10-02', name: 'Mahatma Gandhi Jayanti', type: 'National Holiday' },
    { date: '2026-10-20', name: 'Dussehra (Vijaya Dashami)', type: 'Public Holiday' },
    { date: '2026-11-08', name: 'Diwali (Deepavali)', type: 'Public Holiday' },
    { date: '2026-11-24', name: 'Guru Nanak Jayanti', type: 'Public Holiday' },
    { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' }
  ],
  2027: [
    { date: '2027-01-01', name: "New Year's Day", type: 'Public Holiday' },
    { date: '2027-01-26', name: 'Republic Day', type: 'National Holiday' },
    { date: '2027-03-22', name: 'Holi', type: 'Public Holiday' },
    { date: '2027-03-26', name: 'Good Friday', type: 'Public Holiday' },
    { date: '2027-04-14', name: 'Dr. Ambedkar Jayanti', type: 'Public Holiday' },
    { date: '2027-05-01', name: 'May Day / Labour Day', type: 'Public Holiday' },
    { date: '2027-08-15', name: 'Independence Day', type: 'National Holiday' },
    { date: '2027-10-02', name: 'Mahatma Gandhi Jayanti', type: 'National Holiday' },
    { date: '2027-10-29', name: 'Diwali (Deepavali)', type: 'Public Holiday' },
    { date: '2027-12-25', name: 'Christmas Day', type: 'Public Holiday' }
  ]
};

export function getIndianHolidaysForYear(year = new Date().getFullYear()) {
  const numericYear = parseInt(year) || new Date().getFullYear();

  if (YEAR_MAPPINGS[numericYear]) {
    return YEAR_MAPPINGS[numericYear];
  }

  // Fallback dynamic generator for any arbitrary year using fixed dates
  return [
    { date: `${numericYear}-01-01`, name: "New Year's Day", type: 'Public Holiday' },
    { date: `${numericYear}-01-26`, name: 'Republic Day', type: 'National Holiday' },
    { date: `${numericYear}-04-14`, name: 'Dr. Ambedkar Jayanti', type: 'Public Holiday' },
    { date: `${numericYear}-05-01`, name: 'May Day / Labour Day', type: 'Public Holiday' },
    { date: `${numericYear}-08-15`, name: 'Independence Day', type: 'National Holiday' },
    { date: `${numericYear}-10-02`, name: 'Mahatma Gandhi Jayanti', type: 'National Holiday' },
    { date: `${numericYear}-12-25`, name: 'Christmas Day', type: 'Public Holiday' }
  ];
}
