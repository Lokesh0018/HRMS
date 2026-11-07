/**
 * Centralized Validation & Input Sanitization Utilities for HRMS
 * Strict field validation rules across Profile, Directory, Registration, and API
 */

/**
 * Exact day-level age calculation from YYYY-MM-DD string
 */
export function calculateAge(dobString) {
  if (!dobString) return 0;
  // Parse year, month, day directly to avoid timezone shift
  const match = String(dobString).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    const birthDate = new Date(dobString);
    if (isNaN(birthDate.getTime())) return 0;
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  }

  const birthYear = parseInt(match[1], 10);
  const birthMonth = parseInt(match[2], 10) - 1;
  const birthDay = parseInt(match[3], 10);

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth();
  const currentDay = today.getDate();

  let age = currentYear - birthYear;
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
    age--;
  }
  return age;
}

// -------------------------------------------------------------
// INPUT SANITIZERS (Stripping invalid characters on input/paste)
// -------------------------------------------------------------

/**
 * Sanitize Phone: Digits only (0-9), max 10 digits
 */
export function sanitizePhone(val) {
  if (!val) return '';
  return String(val).replace(/\D/g, '').slice(0, 10);
}

/**
 * Sanitize Full Legal Name: Alphabets (A-Z, a-z) & single spaces between words, max 60 chars
 */
export function sanitizeFullName(val) {
  if (!val) return '';
  // Remove non-alphabets and non-spaces
  let cleaned = String(val).replace(/[^A-Za-z ]/g, '');
  // Disallow leading spaces and multiple consecutive spaces
  cleaned = cleaned.replace(/ +/g, ' ');
  return cleaned.slice(0, 60);
}

/**
 * Sanitize Designation: Alphabets (A-Z, a-z) & single spaces between words, max 50 chars
 */
export function sanitizeDesignation(val) {
  if (!val) return '';
  let cleaned = String(val).replace(/[^A-Za-z ]/g, '');
  cleaned = cleaned.replace(/ +/g, ' ').replace(/^ +/, '');
  return cleaned.slice(0, 50);
}

/**
 * Sanitize Branch Name: Alphabets (A-Z, a-z) & single spaces between words, max 60 chars
 */
export function sanitizeBranchName(val) {
  if (!val) return '';
  let cleaned = String(val).replace(/[^A-Za-z ]/g, '');
  cleaned = cleaned.replace(/ +/g, ' ').replace(/^ +/, '');
  return cleaned.slice(0, 60);
}

/**
 * Sanitize Bank Account: Digits only (0-9), max 16 digits
 */
export function sanitizeBankAccount(val) {
  if (!val) return '';
  return String(val).replace(/\D/g, '').slice(0, 16);
}

/**
 * Sanitize IFSC: Alphanumeric (A-Z, 0-9), uppercase, max 12 chars
 */
export function sanitizeIFSC(val) {
  if (!val) return '';
  return String(val).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
}

// -------------------------------------------------------------
// VALIDATORS (For format check & submit validation)
// -------------------------------------------------------------

/**
 * Validate Phone: Exactly 10 digits
 */
export function validatePhone(phone) {
  if (!phone || typeof phone !== 'string') {
    return { valid: false, error: 'Phone number must contain exactly 10 digits.' };
  }
  const trimmed = phone.trim();
  const isValid = /^\d{10}$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Phone number must contain exactly 10 digits.'
  };
}

/**
 * Validate Designation / Designation Title: Alphabets & single spaces between words, max 50 characters
 */
export function validateDesignation(designation, fieldLabel = 'Designation') {
  if (!designation || typeof designation !== 'string') {
    return { valid: false, error: `${fieldLabel} must contain only alphabets and spaces, and be maximum 50 characters.` };
  }
  const trimmed = designation.trim();
  if (trimmed.length === 0 || trimmed.length > 50) {
    return { valid: false, error: `${fieldLabel} must contain only alphabets and spaces, and be maximum 50 characters.` };
  }
  const isValid = /^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : `${fieldLabel} must contain only alphabets and spaces, and be maximum 50 characters.`
  };
}

/**
 * Validate Full Legal Name: Alphabets and single spaces between words only, max 60 chars
 */
export function validateFullName(name) {
  if (!name || typeof name !== 'string') {
    return { valid: false, error: 'Full legal name must contain only alphabets and maximum 60 characters.' };
  }
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 60) {
    return { valid: false, error: 'Full legal name must contain only alphabets and maximum 60 characters.' };
  }
  const isValid = /^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Full legal name must contain only alphabets and maximum 60 characters.'
  };
}

/**
 * Validate Bank Account Number: Numeric only, maximum 16 digits
 */
export function validateBankAccountNo(accountNo) {
  if (!accountNo || typeof accountNo !== 'string') {
    return { valid: false, error: 'Bank account number must contain only digits and maximum 16 digits.' };
  }
  const trimmed = accountNo.trim();
  if (trimmed.length === 0 || trimmed.length > 16) {
    return { valid: false, error: 'Bank account number must contain only digits and maximum 16 digits.' };
  }
  const isValid = /^\d{1,16}$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Bank account number must contain only digits and maximum 16 digits.'
  };
}

/**
 * Validate IFSC Code: Letters and numbers only, maximum 12 characters
 */
export function validateIFSC(ifsc) {
  if (!ifsc || typeof ifsc !== 'string') {
    return { valid: false, error: 'IFSC code must contain only letters and numbers and maximum 12 characters.' };
  }
  const trimmed = ifsc.trim();
  if (trimmed.length === 0 || trimmed.length > 12) {
    return { valid: false, error: 'IFSC code must contain only letters and numbers and maximum 12 characters.' };
  }
  const isValid = /^[A-Za-z0-9]{1,12}$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'IFSC code must contain only letters and numbers and maximum 12 characters.'
  };
}

/**
 * Validate Branch Name: Alphabets & single spaces between words, maximum 60 characters
 */
export function validateBranchName(branch) {
  if (!branch || typeof branch !== 'string') {
    return { valid: false, error: 'Branch name must contain only alphabets and spaces, and be maximum 60 characters.' };
  }
  const trimmed = branch.trim();
  if (trimmed.length === 0 || trimmed.length > 60) {
    return { valid: false, error: 'Branch name must contain only alphabets and spaces, and be maximum 60 characters.' };
  }
  const isValid = /^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Branch name must contain only alphabets and spaces, and be maximum 60 characters.'
  };
}

/**
 * Validate Date of Birth and Role-based Age Requirement:
 * - Staff: age >= 18
 * - Accountant: age >= 18
 * - Intern: under 18 allowed
 */
export function validateDOB(dob, role = 'Staff') {
  if (!dob || typeof dob !== 'string' || !dob.trim()) {
    return { valid: false, error: 'Date of Birth is required.' };
  }
  const birthDate = new Date(dob);
  if (isNaN(birthDate.getTime())) {
    return { valid: false, error: 'Invalid Date of Birth.' };
  }
  const today = new Date();
  if (birthDate > today) {
    return { valid: false, error: 'Date of Birth cannot be in the future.' };
  }

  const age = calculateAge(dob);
  if (role !== 'Intern' && age < 18) {
    const roleName = (role === 'Accountant') ? 'Accountant' : (role === 'HR') ? 'HR' : (role === 'Admin') ? 'Admin' : 'Staff';
    return { valid: false, error: `${roleName} employee must be at least 18 years old.` };
  }

  return { valid: true, error: null };
}
