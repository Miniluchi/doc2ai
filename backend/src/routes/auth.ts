import express from 'express';
import AuthController from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
const authController = new AuthController();

// Public: these two routes are how a session gets created in the first place.
router.get('/google', authController.getGoogleAuthUrl.bind(authController));
router.get('/google/callback', authController.googleCallback.bind(authController));

// Private.
router.get('/session', requireAuth, authController.getSession.bind(authController));
router.post('/logout', requireAuth, authController.logout.bind(authController));

export default router;
