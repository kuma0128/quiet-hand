'use strict';

const path = require('node:path');
const { fileURLToPath } = require('node:url');

/** True only for our own index.html, whatever query string it carries. */
function isOurPage(url, indexPath) {
  if (typeof url !== 'string' || !url.startsWith('file:')) return false;
  try {
    const norm = (p) => {
      const full = path.resolve(p);
      return process.platform === 'win32' ? full.toLowerCase() : full;
    };
    return norm(fileURLToPath(url.split(/[?#]/)[0])) === norm(indexPath);
  } catch {
    return false;
  }
}

/** Camera, video only, our page only, and never in demo mode. */
function allowRequest({ permission, url, mediaTypes, demoOnly, indexPath }) {
  return (
    !demoOnly &&
    permission === 'media' &&
    Array.isArray(mediaTypes) &&
    mediaTypes.length > 0 &&
    mediaTypes.every((type) => type === 'video') &&
    isOurPage(url, indexPath)
  );
}

function allowCheck({ permission, url, mediaType, demoOnly, indexPath }) {
  return !demoOnly && permission === 'media' && mediaType !== 'audio' && isOurPage(url, indexPath);
}

module.exports = { isOurPage, allowRequest, allowCheck };
