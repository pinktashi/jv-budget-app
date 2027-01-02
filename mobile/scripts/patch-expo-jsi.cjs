// Work around Swift 6.2's pointer capture diagnostic in expo-modules-jsi.
// See https://github.com/expo/expo/issues/52754. Remove after upgrading to a
// release that fixes withEncodedValue and verifying the iOS build.
const fs = require('node:fs');
const path = require('node:path');

const packageFile = require.resolve('expo-modules-jsi/package.json');
const version = JSON.parse(fs.readFileSync(packageFile, 'utf8')).version;
if (version !== '58.0.24') {
  throw new Error(`Review the Expo JSI Swift workaround for expo-modules-jsi ${version} before installing.`);
}

const sourceFile = path.join(path.dirname(packageFile), 'apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift');
const source = fs.readFileSync(sourceFile, 'utf8');
const originalSlot = '    // The isolated closure below runs synchronously on this thread.\n    nonisolated(unsafe) let slot = buffer.baseAddress!';
const patchedSlot = "    let slot = buffer.baseAddress!\n    // Pass the address as a value; the isolated closure runs synchronously.\n    let slotAddress = UInt(bitPattern: slot)";
const originalEncode = '      try JavaScriptActor.assumeIsolated {\n        try encode(JavaScriptValue.Slot(slot), runtime)';
const patchedEncode = '      try JavaScriptActor.assumeIsolated {\n        let slot = UnsafeMutablePointer<facebook.jsi.Value>(bitPattern: slotAddress)!\n        try encode(JavaScriptValue.Slot(slot), runtime)';

if (source.includes(patchedSlot) && source.includes(patchedEncode)) {
  console.log('Expo JSI Swift workaround already applied.');
} else {
  if (source.split(originalSlot).length !== 2 || source.split(originalEncode).length !== 2) {
    throw new Error('Expo JSI Swift source changed. Review the workaround for issue #52754.');
  }
  fs.writeFileSync(sourceFile, source.replace(originalSlot, patchedSlot).replace(originalEncode, patchedEncode));
  console.log('Applied Expo JSI Swift workaround for issue #52754.');
}
