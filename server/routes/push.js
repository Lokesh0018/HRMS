// Device push subscription API (the only notification data stored is the device subscription).
import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/security.js';
import {
  getVapidPublicKey, pushConfigured, saveSubscription, removeSubscription,
  countDevices, isDeviceRegistered, notifyUsers
} from '../services/pushService.js';

const router = express.Router();
const limiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 40, keyGenerator: (req) => `push:${req.user?.id || req.ip}` });

// Public key the browser needs to create a subscription (public by design)
router.get('/vapid-public-key', (_req, res) => {
  res.json({ configured: pushConfigured, publicKey: getVapidPublicKey() || null });
});

// Register this browser for the logged-in user
router.post('/subscribe', authenticateToken, limiter, async (req, res) => {
  try {
    const out = await saveSubscription(req.user.id, req.body?.subscription, { deviceName: req.body?.deviceName, browser: req.body?.browser });
    if (out.error) return res.status(400).json({ error: out.error });
    // Rotated subscription (sent by the service worker): drop the old endpoint if it was ours
    const oldEndpoint = req.body?.oldEndpoint;
    if (typeof oldEndpoint === 'string' && oldEndpoint && oldEndpoint !== req.body?.subscription?.endpoint) {
      await removeSubscription(req.user.id, oldEndpoint).catch(() => {});
    }
    res.json({ message: 'Notifications enabled on this device.', devices: await countDevices(req.user.id) });
  } catch (err) {
    console.error('[PUSH] subscribe failed:', err.message);
    res.status(500).json({ error: 'Could not enable notifications.' });
  }
});

// Remove this browser (only the caller's own subscription can be removed)
router.post('/unsubscribe', authenticateToken, async (req, res) => {
  try {
    const out = await removeSubscription(req.user.id, req.body?.endpoint);
    res.json({ message: out.removed ? 'Notifications turned off on this device.' : 'This device was not registered.', devices: await countDevices(req.user.id) });
  } catch (err) {
    console.error('[PUSH] unsubscribe failed:', err.message);
    res.status(500).json({ error: 'Could not turn off notifications.' });
  }
});

// Is this browser registered for me, and how many devices do I have?
router.post('/status', authenticateToken, async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    res.json({
      configured: pushConfigured,
      thisDevice: endpoint ? await isDeviceRegistered(req.user.id, endpoint) : false,
      devices: await countDevices(req.user.id)
    });
  } catch {
    res.status(500).json({ error: 'Could not read notification status.' });
  }
});

// Send myself a test notification (all my devices)
router.post('/test', authenticateToken, limiter, (req, res) => {
  notifyUsers([req.user.id], { title: 'Notifications are working', body: 'You’ll get HRMS alerts on this device.', url: '/settings', tag: `test-${Date.now()}`, type: 'success' });
  res.json({ message: 'Test notification sent to your registered devices.' });
});

export default router;
