import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exitAppFullscreen,
  isFullscreenActive,
  isFullscreenSupported,
  requestAppFullscreen,
  shouldAttemptAutoFullscreen,
  toggleAppFullscreen,
  type FullscreenDocumentLike,
} from './fullscreen';

test('isFullscreenActive detects standard and vendor-prefixed fullscreen elements', () => {
  const el = {} as Element;
  assert.equal(isFullscreenActive(undefined), false);
  assert.equal(isFullscreenActive({}), false);
  assert.equal(isFullscreenActive({ fullscreenElement: el }), true);
  assert.equal(isFullscreenActive({ webkitFullscreenElement: el }), true);
  assert.equal(isFullscreenActive({ mozFullScreenElement: el }), true);
  assert.equal(isFullscreenActive({ msFullscreenElement: el }), true);
});

test('isFullscreenSupported respects method availability and enabled flags', () => {
  assert.equal(isFullscreenSupported(undefined), false);
  assert.equal(isFullscreenSupported({ documentElement: {} }), false);
  assert.equal(
    isFullscreenSupported({
      fullscreenEnabled: false,
      documentElement: { requestFullscreen: async () => {} },
    }),
    false
  );
  assert.equal(
    isFullscreenSupported({
      fullscreenEnabled: true,
      documentElement: { requestFullscreen: async () => {} },
    }),
    true
  );
  assert.equal(
    isFullscreenSupported({
      documentElement: { webkitRequestFullscreen: () => {} },
    }),
    true
  );
});

test('shouldAttemptAutoFullscreen only returns true when supported and inactive', () => {
  const mockEl = { requestFullscreen: async () => {} };
  assert.equal(
    shouldAttemptAutoFullscreen({ fullscreenEnabled: true, documentElement: mockEl }),
    true
  );
  assert.equal(
    shouldAttemptAutoFullscreen({
      fullscreenEnabled: true,
      fullscreenElement: {} as Element,
      documentElement: mockEl,
    }),
    false
  );
  assert.equal(
    shouldAttemptAutoFullscreen({
      fullscreenEnabled: false,
      documentElement: mockEl,
    }),
    false
  );
});

test('requestAppFullscreen invokes requestFullscreen immediately and handles rejection gracefully', async () => {
  let calledWith: FullscreenOptions | undefined;
  const docOk: FullscreenDocumentLike = {
    fullscreenEnabled: true,
    documentElement: {
      requestFullscreen: async (options?: FullscreenOptions) => {
        calledWith = options;
      },
    },
  };
  assert.equal(await requestAppFullscreen(docOk), true);
  assert.deepEqual(calledWith, { navigationUI: 'hide' });

  const docRejected: FullscreenDocumentLike = {
    fullscreenEnabled: true,
    documentElement: {
      requestFullscreen: async () => {
        throw new Error('Permissions check failed');
      },
    },
  };
  assert.equal(await requestAppFullscreen(docRejected), false);

  const docAlready: FullscreenDocumentLike = {
    fullscreenEnabled: true,
    fullscreenElement: {} as Element,
    documentElement: {
      requestFullscreen: async () => {
        throw new Error('Should not be called');
      },
    },
  };
  assert.equal(await requestAppFullscreen(docAlready), true);
});

test('exitAppFullscreen and toggleAppFullscreen manage state transitions safely', async () => {
  let exitCalled = false;
  const docActive: FullscreenDocumentLike = {
    fullscreenEnabled: true,
    fullscreenElement: {} as Element,
    documentElement: { requestFullscreen: async () => {} },
    exitFullscreen: async () => {
      exitCalled = true;
    },
  };
  assert.equal(await exitAppFullscreen(docActive), true);
  assert.equal(exitCalled, true);

  exitCalled = false;
  assert.equal(await toggleAppFullscreen(docActive), false);
  assert.equal(exitCalled, true);

  let enterCalled = false;
  const docInactive: FullscreenDocumentLike = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    documentElement: {
      requestFullscreen: async () => {
        enterCalled = true;
      },
    },
  };
  assert.equal(await toggleAppFullscreen(docInactive), true);
  assert.equal(enterCalled, true);
});
