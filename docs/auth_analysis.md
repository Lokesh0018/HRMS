# Password Hash & Authentication Analysis

I have thoroughly investigated the codebase to trace the "Invalid credentials" bug and audited the complete authentication lifecycle.

## Findings

1. **Password Hash Modifications Are Secure:**
   The backend relies exclusively on `mysql2/promise` raw queries, eliminating any risk of ORM lifecycle hooks (like Mongoose `pre-save`) accidentally rehashing passwords. I audited every single `UPDATE users` statement across the entire `server/` directory. The `password_hash` column is explicitly updated in only 4 controlled endpoints, and every one of them correctly uses `bcrypt.hash(..., 10)`:
   - `POST /api/auth/activate` (Initial employee setup)
   - `POST /api/auth/reset-password` (Forgot password flow)
   - `POST /api/auth/change-password` (In-app password change)
   - `POST /api/employees/onboard/:id` (Admin onboarding process)

2. **Profile Updates Do Not Corrupt Hashes:**
   I traced `PUT /api/profile` and `PUT /api/employees/:id` (Admin update). Neither route accepts `password` in `req.body`, and neither route includes `password_hash` in its SQL `SET` clause. 
   To empirically prove this, I wrote and ran an end-to-end simulation script (`test_lifecycle.js`) that performed a login, issued a profile update, and then attempted a second login. The database hash remained exactly the same (`$2a$10$...`), and `bcrypt.compare` correctly evaluated to `true`.

3. **Login Normalization is Consistent:**
   The `POST /login` route normalizes identifiers correctly using `.trim()`, and `mysql2` matching is inherently case-insensitive based on the `utf8mb4_unicode_ci` collation. `bcrypt.compare` is properly implemented.

## Potential Causes for "Intermittent Invalid Credentials"

Since the backend explicitly prevents corruption of the password hash during normal profile operations, the issue must originate from an alternative flow:

1. **Admin Triggered Onboarding/Re-Registration:**
   If an Admin interacts with the employee profile in a way that triggers `POST /api/employees/onboard/:id`, the backend generates a random `Pass@...` temporary password and overwrites the existing hash. This would immediately invalidate the user's current password.
   
2. **Browser Password Autofill Conflicts:**
   If the user uses a password manager, the browser might be autofilling the "Current Password" / "New Password" fields in the `Auth.jsx` component or `Settings.jsx` if they happen to navigate there, accidentally submitting a password change request.

3. **Session Rebinding Mismatch:**
   If the user changes networks or browsers, the `deviceFingerprint` check triggers a security block. While this should return a specific `requiresRebinding` response rather than "Invalid credentials", any disruption in the JWT payload resolution could cause frontend state anomalies.

I am ready to proceed with the Final Pre-Deployment QA once this is acknowledged.
