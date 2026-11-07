/**
 * Backend Validation & Input Sanitization Helper for HRMS
 * Enforces strict validation rules across all relevant endpoints
 */

export function calculateAge(dobString) {
  if (!dobString) return 0;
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

export function sanitizePhone(val) {
  if (!val) return '';
  return String(val).replace(/\D/g, '').slice(0, 10);
}

export function sanitizeFullName(val) {
  if (!val) return '';
  let cleaned = String(val).replace(/[^A-Za-z ]/g, '');
  cleaned = cleaned.replace(/ +/g, ' ');
  return cleaned.slice(0, 60);
}

export function sanitizeDesignation(val) {
  if (!val) return '';
  let cleaned = String(val).replace(/[^A-Za-z ]/g, '');
  cleaned = cleaned.replace(/ +/g, ' ').replace(/^ +/, '');
  return cleaned.slice(0, 50);
}

export function sanitizeBranchName(val) {
  if (!val) return '';
  let cleaned = String(val).replace(/[^A-Za-z ]/g, '');
  cleaned = cleaned.replace(/ +/g, ' ').replace(/^ +/, '');
  return cleaned.slice(0, 60);
}

export function sanitizeBankAccount(val) {
  if (!val) return '';
  return String(val).replace(/\D/g, '').slice(0, 16);
}

export function sanitizeIFSC(val) {
  if (!val) return '';
  return String(val).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12);
}

export function validatePhone(phone) {
  if (phone === undefined || phone === null) return { valid: false, error: 'Phone number is required.' };
  const trimmed = String(phone).trim();
  const isValid = /^\d{10}$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Phone number must contain exactly 10 digits.'
  };
}

export function validateDesignation(designation, fieldLabel = 'Designation') {
  if (designation === undefined || designation === null) return { valid: false, error: `${fieldLabel} is required.` };
  const trimmed = String(designation).trim();
  if (trimmed.length === 0 || trimmed.length > 50) {
    return { valid: false, error: `${fieldLabel} must contain only alphabets and spaces, and be maximum 50 characters.` };
  }
  const isValid = /^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : `${fieldLabel} must contain only alphabets and spaces, and be maximum 50 characters.`
  };
}

export function validateFullName(name) {
  if (name === undefined || name === null) return { valid: false, error: 'Full legal name is required.' };
  const trimmed = String(name).trim();
  if (trimmed.length === 0 || trimmed.length > 60) {
    return { valid: false, error: 'Full legal name must contain only alphabets and maximum 60 characters.' };
  }
  const isValid = /^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Full legal name must contain only alphabets and maximum 60 characters.'
  };
}

export function validateBankAccountNo(accountNo) {
  if (accountNo === undefined || accountNo === null) return { valid: false, error: 'Bank account number is required.' };
  const trimmed = String(accountNo).trim();
  if (trimmed.length === 0 || trimmed.length > 16) {
    return { valid: false, error: 'Bank account number must contain only digits and maximum 16 digits.' };
  }
  const isValid = /^\d{1,16}$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Bank account number must contain only digits and maximum 16 digits.'
  };
}

export function validateIFSC(ifsc) {
  if (ifsc === undefined || ifsc === null) return { valid: false, error: 'IFSC code is required.' };
  const trimmed = String(ifsc).trim();
  if (trimmed.length === 0 || trimmed.length > 12) {
    return { valid: false, error: 'IFSC code must contain only letters and numbers and maximum 12 characters.' };
  }
  const isValid = /^[A-Za-z0-9]{1,12}$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'IFSC code must contain only letters and numbers and maximum 12 characters.'
  };
}

export function validateBranchName(branch) {
  if (branch === undefined || branch === null) return { valid: false, error: 'Branch name is required.' };
  const trimmed = String(branch).trim();
  if (trimmed.length === 0 || trimmed.length > 60) {
    return { valid: false, error: 'Branch name must contain only alphabets and spaces, and be maximum 60 characters.' };
  }
  const isValid = /^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmed);
  return {
    valid: isValid,
    error: isValid ? null : 'Branch name must contain only alphabets and spaces, and be maximum 60 characters.'
  };
}

export function validateDOB(dob, role = 'Staff') {
  if (!dob || !String(dob).trim()) {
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

export function validateTextLength(value, max, fieldLabel = 'Field', isRequired = false) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (isRequired) {
      return { valid: false, error: `${fieldLabel} is required.` };
    }
    return { valid: true, error: null };
  }
  const strVal = String(value);
  if (strVal.length > max) {
    return {
      valid: false,
      error: `${fieldLabel} must not exceed ${max} characters.`
    };
  }
  return { valid: true, error: null };
}
