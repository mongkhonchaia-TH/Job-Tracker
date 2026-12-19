"""Ask Gemini for a second opinion. Claude leads: it decides what to ask, and checks every answer before using it.

usage: ask_gemini.py [--file PATH ...] "question"      (or the question on stdin)

The key is never kept in a file:
  * saved as a Network secret for generativelanguage.googleapis.com (header x-goog-api-key): the proxy adds it;
  * or the GEMINI_API_KEY environment variable, for one command.
Never send the ELE sheet (customer company names) or other private data without the owner's OK.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

URL = 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent'
# Always Gemini Helium, thinking level high (owner, 2026-12-19: "ให้ไปใช้ Gemini ฮีเลียมตลอดจำไว้ และระดับความคิดสูง").
# No other model: if Helium is busy, wait and try it again, then report that it did not answer.
MODEL = 'gemini-helium'
THINKING = 'high'
TRIES, WAIT = 3, 20         # seconds before the 2nd try, doubled before the 3rd


def ask(model, text, timeout=300):
    body = json.dumps({'contents': [{'parts': [{'text': text}]}],
                       'generationConfig': {'thinkingConfig': {'thinkingLevel': THINKING}}}).encode()
    req = urllib.request.Request(URL % model, data=body, method='POST', headers={
        'Content-Type': 'application/json',
        'x-goog-api-key': os.environ.get('GEMINI_API_KEY') or 'proxy-injected'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.load(r)
    parts = d['candidates'][0]['content']['parts']
    return ''.join(p.get('text', '') for p in parts if not p.get('thought')), d.get('modelVersion', model)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', action='append', default=[])
    ap.add_argument('question', nargs='?')
    a = ap.parse_args()
    text = a.question or sys.stdin.read()
    for f in a.file:
        text += '\n\n--- %s ---\n%s' % (os.path.basename(f), open(f, encoding='utf-8').read())
    errors = []
    for n in range(TRIES):
        if n:
            time.sleep(WAIT * 2 ** (n - 1))
        m = MODEL
        try:
            answer, used = ask(m, text)
            print('[%s, thinking %s]\n%s' % (used, THINKING, answer))
            return 0
        except urllib.error.HTTPError as e:
            msg = e.read().decode('utf-8', 'replace')
            try:
                msg = json.loads(msg)['error']['message']
            except (ValueError, KeyError, TypeError):
                pass
            errors.append('%s: HTTP %s %s' % (m, e.code, msg[:200]))
            if e.code in (400, 401, 403, 404):
                break                    # a wrong key or request: trying again will not help
        except Exception as e:  # timeout, network
            errors.append('%s: %s' % (m, e))
    print('Gemini did not answer:\n' + '\n'.join(errors), file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
