# Exact question bytes: a field guide

A scorer sees bytes, not "the same text". Two questions that look the same on screen can be different byte sequences, and then they have different SHA-256 hashes. This guide shows how to read a question file as bytes and hash it with Node, so that the bytes you hand off are the bytes you checked.

This is a field guide only. It is not an evidence envelope or a signer, and it changes nothing in the scorer.

## The example question

The example is fictional. It has Chinese text and one accented Latin letter (`é`, written as the single code point U+00E9):

```text
这只基金的费率是多少？café
```

Saved as UTF-8 with **no** newline at the end, it is 38 bytes, and its SHA-256 is:

```text
13d095c297d6ed2d64c3040304804d6a82b7a32a43036a342def0ffcbdfc70ab
```

## Read the bytes and hash them with Node

Read the file as a `Buffer` (do not pass an encoding), and hash that buffer:

```js
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const bytes = readFileSync('question.txt'); // a Buffer: the exact bytes on disk
console.log(bytes.length, createHash('sha256').update(bytes).digest('hex'));
```

To write the example file from Node, give it the bytes yourself:

```js
import { writeFileSync } from 'node:fs';

writeFileSync('question.txt', Buffer.from('这只基金的费率是多少？café', 'utf8'));
```

Do not make the file with `echo` or by pasting from the clipboard:

- `echo` adds a newline at the end (and some shells and terminals change the encoding).
- A clipboard, an editor or a chat box can add a newline, or change `é` to its decomposed form (see below).

## What changes the hash

| Change | Bytes | SHA-256 |
| --- | --- | --- |
| None (an identical copy) | 38 | starts `13d095c2`: the same |
| A newline (`\n`) added at the end | 39 | starts `390a94e1`: different |
| `é` written decomposed: `e` + U+0301 (Unicode NFD) | 39 | starts `fa363f0b`: different |

The decomposed `é` is *canonically equivalent* to the precomposed one: `String.prototype.normalize('NFC')` turns it back into the same string, and it looks the same on screen. But it is a different byte sequence, so the hash is different.

## How to read a different hash

A different hash says only that the bytes are different. It does **not** say by itself that somebody tampered with the question: a newline added by `echo`, an editor setting or a normalization step gives the same result. Compare the bytes (length first, then the last bytes and any non-ASCII characters) to find out what changed before you draw a conclusion.

The test `test/contrib-prompt-bytes-guide.test.mjs` checks every number in this guide.
