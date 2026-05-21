/**
 * Impacts API - Firestore collection 'impacts'
 * POST /api/impacts - Create impact record
 * GET /api/impacts - List impact records (optional ?impactType=...)
 */
const express = require('express');
const router = express.Router();

async function checkUserRevoked(db, userIdentifier) {
  try {
    if (!userIdentifier) return false;
    let userDoc = await db.collection('users').doc(userIdentifier).get();
    if (!userDoc.exists && userIdentifier.includes('@')) {
      const emailKey = userIdentifier.toLowerCase().replace(/[^a-zA-Z0-9]/g, '_');
      userDoc = await db.collection('users').doc('email_' + emailKey).get();
    }
    if (!userDoc.exists) {
      const usersSnapshot = await db.collection('users').get();
      for (const doc of usersSnapshot.docs) {
        const data = doc.data();
        if (data.email === userIdentifier || data.uid === userIdentifier ||
            data.name === userIdentifier || (data.name && userIdentifier.includes(data.name)) ||
            (data.email && userIdentifier.includes(data.email.split('@')[0]))) {
          userDoc = doc;
          break;
        }
      }
    }
    if (!userDoc.exists) return false;
    return userDoc.data().status === 'revoked';
  } catch (error) {
    console.error('Error checking user status:', error);
    return false;
  }
}

const validateApiKey = (req, res, next) => {
  const apiKey = req.headers['x-api-key'] || req.query.apiKey;
  if (!apiKey || apiKey !== process.env.API_KEY) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'Valid API key required'
    });
  }
  next();
};

router.use(validateApiKey);

const COLLECTION = 'impacts';
const VALID_TYPES = [
  'aerial_survey',
  'elephant_population',
  'students_supported',
  'peer_reviewed_articles',
  'mou'
];

module.exports = (db) => {

router.post('/', async (req, res) => {
  try {
    if (!db) {
      return res.status(503).json({ success: false, error: 'Database not available' });
    }

    const data = req.body;
    const user = data.user || 'Unknown User';
    const impactType = data.impactType;

    if (!impactType || !VALID_TYPES.includes(impactType)) {
      return res.status(400).json({
        success: false,
        message: `impactType required. Valid: ${VALID_TYPES.join(', ')}`
      });
    }

    const isRevoked = await checkUserRevoked(db, user);
    if (isRevoked) {
      return res.status(403).json({
        success: false,
        error: 'Access denied',
        message: 'Your account has been suspended.'
      });
    }

    const { category, synced, ...rest } = data;
    const doc = {
      ...rest,
      impactType,
      user,
      submittedAt: new Date().toISOString(),
      timestamp: data.timestamp || new Date().toISOString()
    };

    const docRef = await db.collection(COLLECTION).add(doc);
    console.log('Impact saved:', docRef.id, impactType);

    res.status(201).json({
      success: true,
      message: 'Impact record saved',
      id: docRef.id
    });
  } catch (error) {
    console.error('Impact POST error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to save impact record'
    });
  }
});

router.get('/', async (req, res) => {
  try {
    if (!db) {
      return res.status(503).json({ success: false, error: 'Database not available' });
    }

    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
    const impactType = req.query.impactType;

    const snapshot = await db.collection(COLLECTION)
      .orderBy('submittedAt', 'desc')
      .limit(limit)
      .get();

    let records = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    if (impactType && VALID_TYPES.includes(impactType)) {
      records = records.filter(r => r.impactType === impactType);
    }

    res.json({
      success: true,
      data: records,
      count: records.length
    });
  } catch (error) {
    console.error('Impact GET error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch impact records'
    });
  }
});

  return router;
};
