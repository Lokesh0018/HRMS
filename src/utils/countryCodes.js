export const COUNTRY_CODES = [
  { code: '+91', name: 'India', flag: '🇮🇳' },
  { code: '+1', name: 'United States / Canada', flag: '🇺🇸' },
  { code: '+44', name: 'United Kingdom', flag: '🇬🇧' },
  { code: '+971', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: '+65', name: 'Singapore', flag: '🇸🇬' },
  { code: '+61', name: 'Australia', flag: '🇦🇺' },
  { code: '+49', name: 'Germany', flag: '🇩🇪' },
  { code: '+33', name: 'France', flag: '🇫🇷' },
  { code: '+81', name: 'Japan', flag: '🇯🇵' },
  { code: '+966', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: '+974', name: 'Qatar', flag: '🇶🇦' },
  { code: '+968', name: 'Oman', flag: '🇴🇲' },
  { code: '+965', name: 'Kuwait', flag: '🇰🇼' },
  { code: '+973', name: 'Bahrain', flag: '🇧🇭' },
  { code: '+60', name: 'Malaysia', flag: '🇲🇾' },
  { code: '+64', name: 'New Zealand', flag: '🇳🇿' },
  { code: '+353', name: 'Ireland', flag: '🇮🇪' },
  { code: '+27', name: 'South Africa', flag: '🇿🇦' },
  { code: '+41', name: 'Switzerland', flag: '🇨🇭' },
  { code: '+31', name: 'Netherlands', flag: '🇳🇱' }
];

export function parsePhoneWithCountry(rawPhone) {
  if (!rawPhone || typeof rawPhone !== 'string') {
    return { countryCode: '+91', phone: '' };
  }
  const trimmed = rawPhone.trim();
  const sortedCodes = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);
  const matched = sortedCodes.find(c => trimmed.startsWith(c.code));
  if (matched) {
    const local = trimmed.slice(matched.code.length).replace(/\D/g, '').slice(0, 10);
    return { countryCode: matched.code, phone: local };
  }
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return { countryCode: '+91', phone: digitsOnly.slice(2) };
  }
  return { countryCode: '+91', phone: digitsOnly.slice(0, 10) };
}

export function formatPhoneWithCountry(countryCode = '+91', localPhone = '') {
  if (!localPhone) return '';
  const digits = String(localPhone).replace(/\D/g, '').slice(0, 10);
  if (!digits) return '';
  return `${countryCode || '+91'} ${digits}`;
}
