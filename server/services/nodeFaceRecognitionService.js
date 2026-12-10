import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import faceapi from '@vladmandic/face-api/dist/face-api.node-wasm.js';
import pool from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Model configuration
export const MODEL_NAME = 'FaceRecognitionNet-128d-wasm';
export const MODEL_VERSION = '1.7.15';
export const EMBEDDING_DIMENSION = 128;
export const DEFAULT_EUCLIDEAN_THRESHOLD = 0.45; // Max distance for positive match (conservative)
export const MIN_COSINE_SIMILARITY = 0.89; // Min similarity for positive match

// Stage 2 Anti-Collision Margin Configuration
// Authenticated user must remain strictly closer than the strongest competitor by this minimum margin
export const DEFAULT_IDENTITY_MARGIN = parseFloat(process.env.BIOMETRIC_IDENTITY_MARGIN || '0.02');
export const DEFAULT_COSINE_MARGIN = parseFloat(process.env.BIOMETRIC_COSINE_MARGIN || '0.01');

// Input limits for untrusted camera frames (base64 from the client)
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // decoded bytes per frame
const MAX_IMAGE_PIXELS = 4096 * 4096; // ~16.7 MP: far above any webcam/phone frame, far below a decompression bomb

let isEngineInitialized = false;
let initPromise = null;

/**
 * Initializes TensorFlow WASM backend and loads Face Recognition models from local disk.
 */
export async function initFaceRecognitionEngine() {
  if (isEngineInitialized) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      console.log('[NODE_FACE_ENGINE] Initializing TensorFlow WASM backend...');
      await faceapi.tf.setBackend('wasm');
      await faceapi.tf.ready();

      const modelPath = path.join(__dirname, '..', 'node_modules', '@vladmandic/face-api', 'model');
      console.log(`[NODE_FACE_ENGINE] Loading models from ${modelPath}...`);

      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromDisk(modelPath),
        faceapi.nets.faceLandmark68Net.loadFromDisk(modelPath),
        faceapi.nets.faceRecognitionNet.loadFromDisk(modelPath)
      ]);

      isEngineInitialized = true;
      console.log('✅ [NODE_FACE_ENGINE] Face Recognition Engine (SSD MobileNet + Landmarks + 128D ResNet) loaded and ready on WASM!');
      return true;
    } catch (err) {
      console.error('❌ [NODE_FACE_ENGINE] Failed to initialize Face Recognition Engine:', err);
      throw err;
    }
  })();

  return initPromise;
}

/**
 * Decodes a base64 encoded image string or raw Buffer into a 3D Int32 Tensor [height, width, 3].
 */
export async function decodeImageToTensor(imageInput) {
  if (!imageInput) {
    throw new Error('Image input is empty or undefined.');
  }

  let buffer;
  if (Buffer.isBuffer(imageInput)) {
    buffer = imageInput;
  } else if (typeof imageInput === 'string') {
    let cleanB64 = imageInput;
    if (cleanB64.includes(',')) {
      cleanB64 = cleanB64.split(',')[1];
    }
    buffer = Buffer.from(cleanB64, 'base64');
  } else {
    throw new Error('Unsupported image input type. Expected base64 string or Buffer.');
  }

  if (!buffer || buffer.length === 0) {
    throw new Error('Decoded image buffer is empty.');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Camera frame is too large.');
  }

  // Reject decompression bombs before any full decode: a camera frame never needs more than MAX_IMAGE_PIXELS.
  // (A tiny compressed file can declare e.g. 16k x 16k pixels, which would expand into gigabytes of Int32 tensor.)
  let declared = null;
  try {
    declared = await sharp(buffer, { limitInputPixels: false }).metadata();
  } catch { /* unknown to sharp: the JS fallbacks below enforce their own limits */ }
  if (declared && declared.width && declared.height && declared.width * declared.height > MAX_IMAGE_PIXELS) {
    throw new Error('Camera frame resolution is too large.');
  }

  // 1. Primary decoder: Sharp (supports all JPEG, Progressive JPEG, PNG, WebP, TIFF)
  try {
    const { data, info } = await sharp(buffer, { limitInputPixels: MAX_IMAGE_PIXELS })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    if (info && info.width > 0 && info.height > 0 && data) {
      const values = new Int32Array(data);
      return faceapi.tf.tensor3d(values, [info.height, info.width, 3], 'int32');
    }
  } catch {
    // Sharp failed, fallback to pure JS decoders
  }

  // 2. Fallback: jpeg-js
  try {
    const raw = jpeg.decode(buffer, { useTArray: true, maxResolutionInMP: MAX_IMAGE_PIXELS / 1e6, maxMemoryUsageInMB: 256 });
    if (raw && raw.width > 0 && raw.height > 0 && raw.data) {
      const { width, height, data } = raw;
      const numPixels = width * height;
      const values = new Int32Array(numPixels * 3);
      for (let i = 0; i < numPixels; i++) {
        values[i * 3] = data[i * 4];       // R
        values[i * 3 + 1] = data[i * 4 + 1]; // G
        values[i * 3 + 2] = data[i * 4 + 2]; // B
      }
      return faceapi.tf.tensor3d(values, [height, width, 3], 'int32');
    }
  } catch { /* best-effort; failure is non-fatal */ }

  // 3. Fallback: pngjs (check the IHDR dimensions first; pngjs has no pixel limit of its own)
  try {
    if (buffer.length >= 24) {
      const ihdrW = buffer.readUInt32BE(16);
      const ihdrH = buffer.readUInt32BE(20);
      if (ihdrW * ihdrH > MAX_IMAGE_PIXELS) throw new Error('too large');
    }
    const png = PNG.sync.read(buffer);
    if (png && png.width > 0 && png.height > 0 && png.data) {
      const { width, height, data } = png;
      const numPixels = width * height;
      const values = new Int32Array(numPixels * 3);
      for (let i = 0; i < numPixels; i++) {
        values[i * 3] = data[i * 4];       // R
        values[i * 3 + 1] = data[i * 4 + 1]; // G
        values[i * 3 + 2] = data[i * 4 + 2]; // B
      }
      return faceapi.tf.tensor3d(values, [height, width, 3], 'int32');
    }
  } catch { /* best-effort; failure is non-fatal */ }

  throw new Error('Unable to decode image format. Supported formats: JPEG, PNG, WebP.');
}

/**
 * Normalizes a vector to unit length (L2 norm = 1.0)
 */
export function normalizeVector(vector) {
  if (!vector || !Array.isArray(vector)) return null;
  let sumSq = 0;
  for (let i = 0; i < vector.length; i++) {
    sumSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sumSq) || 1;
  return vector.map(v => v / norm);
}

/**
 * Computes Euclidean Distance between two float vectors.
 */
export function computeEuclideanDistance(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < vecA.length; i++) {
    const diff = Number(vecA[i]) - Number(vecB[i]);
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/**
 * Computes Cosine Similarity between two float vectors.
 */
export function computeCosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.max(-1.0, Math.min(1.0, dot / denom));
}

/**
 * Extracts a high-precision 128-D biometric descriptor with strict quality gates:
 * 1. Image decodes cleanly
 * 2. Exactly 1 face present in the frame
 * 3. Face detection confidence >= 0.65
 * 4. Face bounding box >= 50x50 pixels
 */
export async function extractFaceEmbedding(imageInput, options = {}) {
  await initFaceRecognitionEngine();

  const minConfidence = options.minConfidence || 0.65;
  const minBoxSize = options.minBoxSize || 50;

  let tensor = null;
  try {
    tensor = await decodeImageToTensor(imageInput);

    // Detect all faces with landmarks and 128-D descriptors
    const ssdOptions = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 });
    const detections = await faceapi
      .detectAllFaces(tensor, ssdOptions)
      .withFaceLandmarks()
      .withFaceDescriptors();

    // Quality Gate 1: No Face Detected
    if (!detections || detections.length === 0) {
      return {
        success: false,
        error: 'No face detected in the camera frame. Please ensure your face is clearly visible and well-lit.'
      };
    }

    // Quality Gate 2: Multiple Faces Detected
    if (detections.length > 1) {
      return {
        success: false,
        error: `Multiple faces detected (${detections.length}). Please ensure only one person is in the camera view.`
      };
    }

    const face = detections[0];

    // Quality Gate 3: Detection Confidence
    if (face.detection.score < minConfidence) {
      return {
        success: false,
        error: `Face detection confidence too low (${Math.round(face.detection.score * 100)}%). Please improve lighting and look straight at the camera.`
      };
    }

    // Quality Gate 4: Bounding Box Dimensions
    const box = face.detection.box;
    if (box.width < minBoxSize || box.height < minBoxSize) {
      return {
        success: false,
        error: 'Face is too far from camera. Please move closer to the screen.'
      };
    }

    const rawDescriptor = Array.from(face.descriptor);
    const normalizedDescriptor = normalizeVector(rawDescriptor);

    return {
      success: true,
      embedding: normalizedDescriptor,
      dim: normalizedDescriptor.length,
      detectionScore: parseFloat(face.detection.score.toFixed(4)),
      box: {
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height)
      },
      model: MODEL_NAME,
      version: MODEL_VERSION
    };
  } catch (err) {
    console.error('[NODE_FACE_ENGINE] Extraction error:', err.message);
    return {
      success: false,
      error: 'Biometric extraction failed: the camera frame could not be processed. Please try again.'
    };
  } finally {
    if (tensor) {
      tensor.dispose();
    }
  }
}

/**
 * Performs strict 1:1 face verification of a live camera image against an enrolled 128-D template.
 * Thresholds:
 * - Euclidean Distance <= threshold (default 0.48)
 * - Cosine Similarity >= 0.82
 */
// In-memory cache for competitor templates to optimize 3-frame sequences and frequent punches
let competitorTemplateCache = {
  timestamp: 0,
  templates: [] // [{ userId, embedding }]
};
const TEMPLATE_CACHE_TTL_MS = 30000; // 30 seconds TTL

/**
 * Invalidates the in-memory competitor templates cache (called on new face enrollment).
 */
export function invalidateBiometricTemplateCache() {
  competitorTemplateCache = { timestamp: 0, templates: [] };
}

/**
 * Retrieves enrolled face templates for active employees from the database.
 * Filters out the claimed user ID. Keeps templates strictly server-side.
 */
export async function getOtherEnrolledTemplates(excludeUserId = null) {
  const now = Date.now();
  if (now - competitorTemplateCache.timestamp > TEMPLATE_CACHE_TTL_MS || competitorTemplateCache.templates.length === 0) {
    try {
      const [rows] = await pool.query(
        `SELECT t.user_id, t.embedding 
         FROM face_templates t
         INNER JOIN users u ON u.id = t.user_id
         WHERE (t.model_name = ? OR t.model_name = 'FaceRecognitionNet-128d' OR t.model_name LIKE 'FaceRecognitionNet-128d%') 
           AND (t.embedding_dimension = ? OR t.embedding_dimension IS NULL)
           AND u.status = 'Active'`,
        [MODEL_NAME, EMBEDDING_DIMENSION]
      );

      const parsedList = [];
      for (const row of rows) {
        if (!row.embedding) continue;
        let emb = null;
        if (Array.isArray(row.embedding) && row.embedding.length === EMBEDDING_DIMENSION) {
          emb = row.embedding;
        } else if (typeof row.embedding === 'string') {
          try {
            const parsed = JSON.parse(row.embedding);
            if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
              emb = parsed;
            }
          } catch { /* best-effort; failure is non-fatal */ }
        } else if (Buffer.isBuffer(row.embedding)) {
          try {
            const parsed = JSON.parse(row.embedding.toString('utf8'));
            if (Array.isArray(parsed) && parsed.length === EMBEDDING_DIMENSION) {
              emb = parsed;
            }
          } catch { /* best-effort; failure is non-fatal */ }
        }
        if (emb) {
          parsedList.push({
            userId: row.user_id,
            embedding: emb
          });
        }
      }

      competitorTemplateCache = {
        timestamp: now,
        templates: parsedList
      };
    } catch (err) {
      console.error('[NODE_FACE_ENGINE] Error retrieving enrolled templates for anti-collision:', err.message);
    }
  }

  if (!excludeUserId) {
    return competitorTemplateCache.templates;
  }
  return competitorTemplateCache.templates.filter(t => t.userId !== excludeUserId);
}

/**
 * STAGE 2 — ANTI-COLLISION / IMPOSTOR CHECK
 * Compares the live embedding against all other enrolled active employee templates using the exact
 * same Euclidean distance and Cosine similarity metrics.
 *
 * REJECTION RULE:
 * If another enrolled employee produces biometric evidence that is equal to or stronger than
 * the claimed employee according to recognition metrics (or within the separation margin),
 * reject the verification as a biometric identity collision.
 *
 * @param {Array<number>} liveEmbedding
 * @param {number} claimedDist
 * @param {number} claimedSim
 * @param {Array<{userId: string, embedding: Array<number>}>} otherTemplates
 * @param {number} identityMargin
 * @param {number} cosineMargin
 * @returns {{ isCollision: boolean, bestCompetitorUserId: string|null, competitorDistance: number|null, competitorCosine: number|null, separationMargin: number|null }}
 */
export function evaluateAntiCollision(liveEmbedding, claimedDist, claimedSim, otherTemplates = [], identityMargin = DEFAULT_IDENTITY_MARGIN, cosineMargin = DEFAULT_COSINE_MARGIN) {
  if (!otherTemplates || otherTemplates.length === 0) {
    return {
      isCollision: false,
      bestCompetitorUserId: null,
      competitorDistance: null,
      competitorCosine: null,
      separationMargin: null
    };
  }

  let minCompDist = Infinity;
  let maxCompSim = -Infinity;
  let bestCompetitorUserId = null;

  for (const comp of otherTemplates) {
    const compDist = computeEuclideanDistance(comp.embedding, liveEmbedding);
    const compSim = computeCosineSimilarity(comp.embedding, liveEmbedding);

    if (compDist < minCompDist) {
      minCompDist = compDist;
      bestCompetitorUserId = comp.userId;
    }
    if (compSim > maxCompSim) {
      maxCompSim = compSim;
    }
  }

  const competitorDistance = parseFloat(minCompDist.toFixed(4));
  const competitorCosine = parseFloat(maxCompSim.toFixed(4));
  const separationMargin = parseFloat((competitorDistance - claimedDist).toFixed(4));

  // Security Invariant: Claimed identity MUST have clearly better biometric evidence
  // than competing enrolled identities.
  // Rejection rules:
  // 1. Competitor is closer than or equal to claimed identity: competitorDistance <= claimedDist
  // 2. Competitor has higher than or equal cosine similarity: competitorCosine >= claimedSim
  // 3. Borderline separation check: if claimed identity fails to maintain a clear margin over the closest competitor
  const isCompetitorStrongerOrEqual = (competitorDistance <= claimedDist) || (competitorCosine >= claimedSim);
  const failsSeparationMargin = (claimedDist > (competitorDistance - identityMargin)) && (claimedSim < (competitorCosine + cosineMargin));
  const isCollision = isCompetitorStrongerOrEqual || failsSeparationMargin;

  return {
    isCollision,
    bestCompetitorUserId,
    competitorDistance,
    competitorCosine,
    separationMargin
  };
}

/**
 * Performs server-side Two-Stage 1:1 biometric verification:
 * STAGE 1: Verify against authenticated user's enrolled template (Euclidean <= threshold AND Cosine >= 0.89)
 * STAGE 2: Anti-collision check against other enrolled employee templates
 */
export async function verify1to1(enrolledEmbedding, liveImageInput, thresholdOrOptions = DEFAULT_EUCLIDEAN_THRESHOLD, maybeOptions = {}) {
  let threshold = DEFAULT_EUCLIDEAN_THRESHOLD;
  let options = {};

  if (typeof thresholdOrOptions === 'number') {
    threshold = thresholdOrOptions;
    options = maybeOptions || {};
  } else if (typeof thresholdOrOptions === 'object' && thresholdOrOptions !== null) {
    options = thresholdOrOptions;
    threshold = options.threshold || DEFAULT_EUCLIDEAN_THRESHOLD;
  }

  const { claimedUserId = null, otherTemplates = null, identityMargin = DEFAULT_IDENTITY_MARGIN, cosineMargin = DEFAULT_COSINE_MARGIN } = options;

  if (!enrolledEmbedding || !Array.isArray(enrolledEmbedding) || enrolledEmbedding.length !== EMBEDDING_DIMENSION) {
    return {
      success: false,
      verified: false,
      error: 'Enrolled biometric template is missing or invalid. Please enroll your Face ID first.'
    };
  }

  // Extract live embedding
  const extractResult = await extractFaceEmbedding(liveImageInput);
  if (!extractResult.success) {
    return {
      success: false,
      verified: false,
      error: extractResult.error || 'Failed to detect face in live camera frame.'
    };
  }

  const liveEmbedding = extractResult.embedding;

  // Validate vector numbers
  const hasInvalidNum = enrolledEmbedding.some(v => isNaN(v) || !isFinite(v)) ||
                        liveEmbedding.some(v => isNaN(v) || !isFinite(v));
  if (hasInvalidNum) {
    return {
      success: false,
      verified: false,
      error: 'Biometric template corrupted with invalid numerical values.'
    };
  }

  // STAGE 1 — CLAIMED IDENTITY VERIFICATION
  const euclideanDist = computeEuclideanDistance(enrolledEmbedding, liveEmbedding);
  const cosineSim = computeCosineSimilarity(enrolledEmbedding, liveEmbedding);
  const isStage1Match = (euclideanDist <= threshold) && (cosineSim >= MIN_COSINE_SIMILARITY);

  if (!isStage1Match) {
    console.log('[BIOMETRIC_STAGE1_FAIL]', {
      claimedUserId,
      claimedDistance: parseFloat(euclideanDist.toFixed(4)),
      claimedCosine: parseFloat(cosineSim.toFixed(4)),
      threshold,
      minCosine: MIN_COSINE_SIMILARITY
    });
    return {
      success: true,
      verified: false,
      distance: parseFloat(euclideanDist.toFixed(4)),
      similarityScore: parseFloat(cosineSim.toFixed(4)),
      threshold,
      detectionScore: extractResult.detectionScore,
      model: MODEL_NAME,
      reason: `Biometric Identity Mismatch (Distance: ${euclideanDist.toFixed(4)} > ${threshold} or Cosine Sim: ${cosineSim.toFixed(4)} < ${MIN_COSINE_SIMILARITY})`,
      error: 'Biometric Identity Mismatch: Face does not match the enrolled profile.'
    };
  }

  // STAGE 2 — ANTI-COLLISION / IMPOSTOR CHECK
  const competitors = otherTemplates || (claimedUserId ? await getOtherEnrolledTemplates(claimedUserId) : []);
  const antiCollision = evaluateAntiCollision(liveEmbedding, euclideanDist, cosineSim, competitors, identityMargin, cosineMargin);

  // Server-side diagnostic logging (NO raw embeddings or images logged)
  console.log('[BIOMETRIC_DIAGNOSTIC_1TO1]', {
    claimedUserId,
    claimedDistance: parseFloat(euclideanDist.toFixed(4)),
    claimedCosine: parseFloat(cosineSim.toFixed(4)),
    competitorDistance: antiCollision.competitorDistance,
    competitorCosine: antiCollision.competitorCosine,
    separationMargin: antiCollision.separationMargin,
    isStrongestIdentity: !antiCollision.isCollision,
    finalResult: !antiCollision.isCollision ? 'PASS' : 'COLLISION_REJECT'
  });

  if (antiCollision.isCollision) {
    return {
      success: true,
      verified: false,
      distance: parseFloat(euclideanDist.toFixed(4)),
      similarityScore: parseFloat(cosineSim.toFixed(4)),
      threshold,
      detectionScore: extractResult.detectionScore,
      model: MODEL_NAME,
      reason: 'Biometric Identity Could Not Be Confirmed',
      error: 'Biometric Identity Could Not Be Confirmed'
    };
  }

  return {
    success: true,
    verified: true,
    distance: parseFloat(euclideanDist.toFixed(4)),
    similarityScore: parseFloat(cosineSim.toFixed(4)),
    threshold,
    detectionScore: extractResult.detectionScore,
    model: MODEL_NAME,
    reason: 'Biometric Identity Confirmed'
  };
}

/**
 * Performs server-authoritative Two-Stage multi-frame biometric verification across 3 fresh camera frames.
 * Requires consistent identity evidence across frames:
 * - Each frame must pass Stage 1 (Claimed template match: Euclidean <= 0.45 AND Cosine >= 0.89)
 * - Each frame must pass Stage 2 (Anti-Collision check against other active employee templates)
 * - All frames must consistently pass both stages
 * - Pairwise inter-frame consistency verifies no subject substitution occurred
 */
export async function verifyMultiFrame(enrolledEmbedding, frames, thresholdOrOptions = DEFAULT_EUCLIDEAN_THRESHOLD, maybeOptions = {}) {
  let threshold = DEFAULT_EUCLIDEAN_THRESHOLD;
  let options = {};

  if (typeof thresholdOrOptions === 'number') {
    threshold = thresholdOrOptions;
    options = maybeOptions || {};
  } else if (typeof thresholdOrOptions === 'object' && thresholdOrOptions !== null) {
    options = thresholdOrOptions;
    threshold = options.threshold || DEFAULT_EUCLIDEAN_THRESHOLD;
  }

  const { claimedUserId = null, otherTemplates = null, identityMargin = DEFAULT_IDENTITY_MARGIN, cosineMargin = DEFAULT_COSINE_MARGIN } = options;

  if (!enrolledEmbedding || !Array.isArray(enrolledEmbedding) || enrolledEmbedding.length !== EMBEDDING_DIMENSION) {
    return {
      success: false,
      verified: false,
      error: 'Enrolled biometric template is missing or invalid. Please enroll your Face ID first.'
    };
  }

  if (!frames || !Array.isArray(frames) || frames.length < 3) {
    return {
      success: false,
      verified: false,
      error: 'Multi-frame biometric verification requires at least 3 camera frames.'
    };
  }

  const targetFrames = frames.slice(0, 3);

  // Anti-replay check: ensure frames are not identical copies of a single static image
  if (targetFrames[0] === targetFrames[1] && targetFrames[1] === targetFrames[2]) {
    return {
      success: false,
      verified: false,
      error: 'Static frame replay detected. Biometric verification requires fresh live camera frames.'
    };
  }

  // Pre-fetch competitor templates once for the 3-frame sequence
  const competitors = otherTemplates || (claimedUserId ? await getOtherEnrolledTemplates(claimedUserId) : []);

  const frameResults = [];

  for (let i = 0; i < targetFrames.length; i++) {
    const frameImg = targetFrames[i];
    if (!frameImg) {
      frameResults.push({
        frameIndex: i + 1,
        success: false,
        match: false,
        error: 'Empty frame data'
      });
      continue;
    }

    const extractRes = await extractFaceEmbedding(frameImg);
    if (!extractRes.success) {
      frameResults.push({
        frameIndex: i + 1,
        success: false,
        match: false,
        error: extractRes.error || 'Failed to detect face'
      });
      continue;
    }

    const hasInvalid = extractRes.embedding.some(v => isNaN(v) || !isFinite(v));
    if (hasInvalid) {
      frameResults.push({
        frameIndex: i + 1,
        success: false,
        match: false,
        error: 'Corrupted embedding'
      });
      continue;
    }

    // STAGE 1 — CLAIMED IDENTITY
    const dist = computeEuclideanDistance(enrolledEmbedding, extractRes.embedding);
    const sim = computeCosineSimilarity(enrolledEmbedding, extractRes.embedding);
    const isStage1Match = (dist <= threshold) && (sim >= MIN_COSINE_SIMILARITY);

    // STAGE 2 — ANTI-COLLISION CHECK
    let isCollision = false;
    let antiCollision = null;
    if (isStage1Match && competitors.length > 0) {
      antiCollision = evaluateAntiCollision(extractRes.embedding, dist, sim, competitors, identityMargin, cosineMargin);
      isCollision = antiCollision.isCollision;
    }

    // Diagnostic logging per frame (safe, server-side only)
    console.log(`[BIOMETRIC_DIAGNOSTIC_FRAME_${i + 1}]`, {
      claimedUserId,
      claimedDistance: parseFloat(dist.toFixed(4)),
      claimedCosine: parseFloat(sim.toFixed(4)),
      competitorDistance: antiCollision ? antiCollision.competitorDistance : null,
      competitorCosine: antiCollision ? antiCollision.competitorCosine : null,
      separationMargin: antiCollision ? antiCollision.separationMargin : null,
      isStrongestIdentity: !isCollision,
      framePassed: isStage1Match && !isCollision
    });

    const passesBothStages = isStage1Match && !isCollision;

    frameResults.push({
      frameIndex: i + 1,
      success: true,
      match: passesBothStages,
      stage1Match: isStage1Match,
      collision: isCollision,
      distance: parseFloat(dist.toFixed(4)),
      similarityScore: parseFloat(sim.toFixed(4)),
      detectionScore: extractRes.detectionScore,
      embedding: extractRes.embedding
    });
  }

  const matchedFrames = frameResults.filter(f => f.match);
  const matchedCount = matchedFrames.length;

  // Consistency Gate 1: Require consistent identity evidence across all frames (all 3 must match)
  if (matchedCount < targetFrames.length) {
    const hasCollision = frameResults.some(f => f.collision);
    const reasonText = hasCollision 
      ? 'Biometric Identity Could Not Be Confirmed'
      : `Biometric identity could not be confirmed consistently across all frames (${matchedCount}/${targetFrames.length} matched).`;
    const errorText = 'Biometric Identity Could Not Be Confirmed';

    console.log('[BIOMETRIC_MULTI_FRAME_RESULT]', {
      claimedUserId,
      matchedCount,
      totalFrames: targetFrames.length,
      hasCollision,
      finalResult: 'REJECT'
    });

    return {
      success: true,
      verified: false,
      matchedCount,
      totalFrames: targetFrames.length,
      threshold,
      model: MODEL_NAME,
      reason: reasonText,
      error: errorText,
      frameResults: frameResults.map(r => ({
        frameIndex: r.frameIndex,
        success: r.success,
        match: r.match,
        distance: r.distance,
        similarityScore: r.similarityScore
      }))
    };
  }

  // Consistency Gate 2: Inter-frame consistency between matched frames
  let pairwiseConsistent = true;
  for (let i = 0; i < matchedFrames.length; i++) {
    for (let j = i + 1; j < matchedFrames.length; j++) {
      const pairDist = computeEuclideanDistance(matchedFrames[i].embedding, matchedFrames[j].embedding);
      const diffDist = Math.abs(matchedFrames[i].distance - matchedFrames[j].distance);
      if (pairDist > DEFAULT_EUCLIDEAN_THRESHOLD || diffDist > 0.18) {
        pairwiseConsistent = false;
        break;
      }
    }
    if (!pairwiseConsistent) break;
  }

  if (!pairwiseConsistent) {
    return {
      success: true,
      verified: false,
      matchedCount,
      totalFrames: targetFrames.length,
      threshold,
      model: MODEL_NAME,
      reason: 'Biometric capture exhibited inconsistent facial variation across frames.',
      error: 'Biometric Identity Could Not Be Confirmed',
      frameResults: frameResults.map(r => ({
        frameIndex: r.frameIndex,
        success: r.success,
        match: r.match,
        distance: r.distance,
        similarityScore: r.similarityScore
      }))
    };
  }

  const avgDist = parseFloat((matchedFrames.reduce((acc, f) => acc + f.distance, 0) / matchedCount).toFixed(4));
  const avgSim = parseFloat((matchedFrames.reduce((acc, f) => acc + f.similarityScore, 0) / matchedCount).toFixed(4));

  console.log('[BIOMETRIC_MULTI_FRAME_RESULT]', {
    claimedUserId,
    matchedCount,
    totalFrames: targetFrames.length,
    distance: avgDist,
    similarityScore: avgSim,
    finalResult: 'PASS'
  });

  return {
    success: true,
    verified: true,
    matchedCount,
    totalFrames: targetFrames.length,
    distance: avgDist,
    similarityScore: avgSim,
    threshold,
    model: MODEL_NAME,
    reason: 'Biometric Identity Confirmed across multiple frames'
  };
}

export default {
  initFaceRecognitionEngine,
  decodeImageToTensor,
  extractFaceEmbedding,
  verify1to1,
  verifyMultiFrame,
  evaluateAntiCollision,
  getOtherEnrolledTemplates,
  invalidateBiometricTemplateCache,
  computeEuclideanDistance,
  computeCosineSimilarity,
  normalizeVector,
  MODEL_NAME,
  MODEL_VERSION,
  EMBEDDING_DIMENSION,
  DEFAULT_EUCLIDEAN_THRESHOLD,
  MIN_COSINE_SIMILARITY,
  DEFAULT_IDENTITY_MARGIN,
  DEFAULT_COSINE_MARGIN
};
