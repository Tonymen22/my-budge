// Vercel Speed Insights initialization
// This script initializes Vercel Speed Insights for performance monitoring

(function() {
    'use strict';
    
    // Initialize the Speed Insights queue
    if (!window.si) {
        window.si = function() {
            (window.siq = window.siq || []).push(arguments);
        };
    }
    
    // Detect environment
    function isDevelopment() {
        try {
            return window.location.hostname === 'localhost' || 
                   window.location.hostname === '127.0.0.1' ||
                   window.location.hostname.includes('192.168.');
        } catch {
            return false;
        }
    }
    
    // Get the appropriate script source
    function getScriptSrc() {
        if (isDevelopment()) {
            return 'https://va.vercel-scripts.com/v1/speed-insights/script.debug.js';
        }
        return 'https://va.vercel-scripts.com/v1/speed-insights/script.js';
    }
    
    // Inject the Speed Insights script
    function injectScript() {
        // Don't load in development mode
        if (isDevelopment()) {
            console.log('[Speed Insights] Development mode detected - tracking disabled');
            return;
        }
        
        var script = document.createElement('script');
        script.src = getScriptSrc();
        script.defer = true;
        script.setAttribute('data-sdkn', '@vercel/speed-insights');
        script.setAttribute('data-sdkv', '2.1.1');
        
        script.onerror = function() {
            console.warn('[Speed Insights] Failed to load tracking script');
        };
        
        // Insert before the first script tag or append to head
        var firstScript = document.getElementsByTagName('script')[0];
        if (firstScript && firstScript.parentNode) {
            firstScript.parentNode.insertBefore(script, firstScript);
        } else {
            document.head.appendChild(script);
        }
    }
    
    // Initialize on page load
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectScript);
    } else {
        injectScript();
    }
})();
