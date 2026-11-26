import express from 'express';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { authenticateToken } from '../middleware/auth.js';
import { 
  extractFaceEmbedding, 
  verify1to1, 
  verifyMultiFrame,
  MODEL_NAME, 
  MODEL_VERSION, 
  EMBEDDING_DIMENSION,
  DEFAULT_EUCLIDEAN_THRESHOLD,
  invalidateBiometricTemplateCache
} from '../services/nodeFaceRecognitionService.js';
import { JWT_SECRET } from '../config/index.js';

const router = express.Router();

// ----------------------------------------------------------------
// 1. POST /api/biometrics/enroll
// Staff / Intern enrolls or re-scans face template via Node.js FaceRecognitionNet 128D
// ----------------------------------------------------------------
router.post('/enroll', authenticateToken, async (req, res) => {
  const { image } = req.body;
  const userId = req.user.id;

  if (!image) {
    return res.status(400).json({ error: 'Valid face camera frame image is required for biometric enrollment.' });
  }

  try {
    // 1. Verify user exists
    const [userRows] = await pool.query('SELECT id, full_name, email FROM users WHERE id = ?', [userId]);
    if (userRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // 2. Extract 128-D embedding with strict quality gates
    const extractRes = await extractFaceEmbedding(image);
    if (!extractRes.success) {
      return res.status(400).json({ error: extractRes.error });
    }

    const embedding = extractRes.embedding;

    // 3. Upsert face template in dedicated `face_templates` table
    const [existing] = await pool.query(
      'SELECT id FROM face_templates WHERE user_id = ? LIMIT 1',
      [userId]
    );

    if (existing.length > 0) {
      await pool.query(
        `UPDATE face_templates 
         SET embedding = ?, model_name = ?, embedding_dimension = ?, updated_at = NOW() 
         WHERE id = ?`,
        [JSON.stringify(embedding), MODEL_NAME, EMBEDDING_DIMENSION, existing[0].id]
      );
    } else {
      await pool.query(
        `INSERT INTO face_templates 
         (user_id, model_name, embedding_dimension, embedding, created_at, updated_at) 
         VALUES (?, ?, ?, ?, NOW(), NOW())`,
        [userId, MODEL_NAME, EMBEDDING_DIMENSION, JSON.stringify(embedding)]
      );
    }

    // Invalidate competitor template cache so newly enrolled face is recognized immediately in anti-collision
    invalidateBiometricTemplateCache();

    // 4. Update user flag
    await pool.query(
      `UPDATE users 
       SET is_face_enrolled = 1, face_enrolled_at = NOW(), face_biometric_data = ? 
       WHERE id = ?`,
      [JSON.stringify({ enrolled: true, model: MODEL_NAME, dimension: EMBEDDING_DIMENSION }), userId]
    );

    return res.json({
      success: true,
      message: 'Facial biometrics enrolled successfully.',
      model: MODEL_NAME,
      dimension: EMBEDDING_DIMENSION,
      detectionScore: extractRes.detectionScore
    });

  } catch (err) {
    console.error('[BIOMETRICS] Enrollment error:', err);
    return res.status(500).json({ error: 'Error enrolling face profile: ' + err.message });
  }
});

// ----------------------------------------------------------------
// 2. POST /api/biometrics/verify-face
// Strict server-authoritative face verification against the authenticated user's template
// Supports multi-frame verification across 3 fresh camera frames
// ----------------------------------------------------------------
router.post('/verify-face', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const { image, images } = req.body;

  const frames = Array.isArray(images) && images.length > 0 ? images : (image ? [image] : []);

  if (frames.length === 0) {
    return res.status(400).json({ 
      verified: false, 
      error: 'Live camera image frame is required for biometric verification.' 
    });
  }

  try {
    // 1. Fetch user enrollment info
    const [userRows] = await pool.query(
      'SELECT id, full_name, is_face_enrolled, face_biometric_data FROM users WHERE id = ?',
      [userId]
    );

    if (userRows.length === 0) {
      return res.status(404).json({ verified: false, error: 'User account not found.' });
    }

    const user = userRows[0];

    // 2. Fetch authoritative template from `face_templates` (support both -wasm and default schema model names)
    const [templateRows] = await pool.query(
      `SELECT embedding, model_name, embedding_dimension 
       FROM face_templates 
       WHERE user_id = ? 
         AND (model_name = ? OR model_name = 'FaceRecognitionNet-128d' OR model_name LIKE 'FaceRecognitionNet-128d%') 
         AND (embedding_dimension = ? OR embedding_dimension IS NULL) 
       ORDER BY updated_at DESC 
       LIMIT 1`,
      [userId, MODEL_NAME, EMBEDDING_DIMENSION]
    );

    let storedEmbedding = null;

    if (templateRows.length > 0 && templateRows[0].embedding) {
      const raw = templateRows[0].embedding;
      if (Array.isArray(raw) && raw.length === EMBEDDING_DIMENSION) {
        storedEmbedding = raw;
      } else if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
            storedEmbedding = parsed;
          }
        } catch (e) {}
      } else if (Buffer.isBuffer(raw)) {
        try {
          const parsed = JSON.parse(raw.toString('utf8'));
          if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
            storedEmbedding = parsed;
          }
        } catch (e) {}
      }
    }

    // Fallback: If face_templates row is temporarily missing or unparsed, check user.face_biometric_data
    if (!storedEmbedding && user.face_biometric_data) {
      try {
        const bioData = typeof user.face_biometric_data === 'string' 
          ? JSON.parse(user.face_biometric_data) 
          : user.face_biometric_data;
        const emb = bioData?.embedding || (Array.isArray(bioData) && bioData.length === EMBEDDING_DIMENSION ? bioData : null);
        if (Array.isArray(emb) && emb.length === EMBEDDING_DIMENSION) {
          storedEmbedding = emb;
        }
      } catch (e) {}
    }

    if (!storedEmbedding) {
      return res.status(400).json({
        verified: false,
        requiresEnrollment: true,
        error: 'No enrolled Face ID profile found for this account. Please enroll your biometrics in Profile / Settings.'
      });
    }

    // Self-heal: If user has a valid template but users.is_face_enrolled flag was 0 or out of sync, reconcile it
    if (!user.is_face_enrolled) {
      pool.query('UPDATE users SET is_face_enrolled = 1, face_enrolled_at = COALESCE(face_enrolled_at, NOW()) WHERE id = ?', [userId]).catch(() => {});
    }

    // 3. Verification: Multi-frame if sequence provided, else fallback to 1:1
    // Pass claimedUserId for Two-Stage verification (Claimed template + Anti-collision)
    let verifyRes;
    if (frames.length >= 3) {
      verifyRes = await verifyMultiFrame(storedEmbedding, frames, DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: userId });
    } else {
      verifyRes = await verify1to1(storedEmbedding, frames[0], DEFAULT_EUCLIDEAN_THRESHOLD, { claimedUserId: userId });
    }

    if (!verifyRes.success || !verifyRes.verified) {
      return res.status(403).json({
        verified: false,
        distance: verifyRes.distance,
        similarityScore: verifyRes.similarityScore,
        threshold: verifyRes.threshold,
        error: verifyRes.error || verifyRes.reason || 'Biometric Identity Mismatch: Face does not match the enrolled profile.'
      });
    }

    return res.json({
      verified: true,
      matchedCount: verifyRes.matchedCount,
      totalFrames: verifyRes.totalFrames,
      distance: verifyRes.distance,
      similarityScore: verifyRes.similarityScore,
      threshold: verifyRes.threshold,
      model: MODEL_NAME,
      message: 'Biometric Identity Confirmed'
    });

  } catch (err) {
    console.error('[BIOMETRICS] Verification error:', err);
    return res.status(500).json({ 
      verified: false, 
      error: 'Biometric verification error: ' + err.message 
    });
  }
});

// ----------------------------------------------------------------
// 3. GET /api/biometrics/status
// Check if logged-in user has an active face enrollment
// ----------------------------------------------------------------
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.is_face_enrolled, u.face_enrolled_at, t.model_name, t.embedding_dimension, t.updated_at
       FROM users u
       LEFT JOIN face_templates t ON u.id = t.user_id
       WHERE u.id = ?`,
      [req.user.id]
    );

    const data = rows[0] || {};
    const isEnrolled = Boolean(data.is_face_enrolled && data.embedding_dimension === EMBEDDING_DIMENSION);

    res.json({
      isFaceEnrolled: isEnrolled,
      enrolledAt: data.face_enrolled_at || data.updated_at || null,
      model: data.model_name || MODEL_NAME,
      dimension: EMBEDDING_DIMENSION
    });
  } catch (err) {
    res.status(500).json({ error: 'Error fetching biometric status: ' + err.message });
  }
});

export default router;
