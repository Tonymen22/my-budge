// Vercel Web Analytics initialization
// This file imports and initializes the @vercel/analytics package

import { inject } from '@vercel/analytics';

// Initialize Vercel Web Analytics
inject({
    mode: 'auto', // Automatically detect development vs production
    debug: false  // Set to true for debugging
});

console.log('Vercel Web Analytics initialized');
