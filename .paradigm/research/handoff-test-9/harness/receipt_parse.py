#!/usr/bin/env python3
"""Tiny standalone receipt parser for the harness (spec E5, docs/specs/paradigm-9.md).

A CROSS-CHECK ONLY since phase 1: the product's parser (`parseReceipt` in
packages/paradigm-mcp/src/utils/receipt.ts) is what the measures use, read through phase1.py (the
row the product's hook wrote in the run, and a replay of the same payload through
`paradigm internal receipt-ingest`). phase1.py reports every place this file and the product differ.
It is stricter than the product on purpose in one way: `parses` needs zero unparsed lines.

Grammar:
    RECEIPT <id>
    item <id> <done|na|notdone> <text>
    note <id> <applied|na> <text>
    blocker <code> <target> <text>
    flag <code> <target> <text>
    END

Rules taken from E5: case-insensitive keywords; a leading bullet and backticks are accepted; the LAST
block in the text is the one read; a missing END is survived; lines inside the block that do not parse
are counted.

usage: receipt_parse.py <file>      prints the parse as JSON ('-' reads stdin)
       receipt_parse.py --selftest
"""
import json
import re
import sys

KINDS = ('item', 'note', 'blocker', 'flag')
ITEM_STATUS = ('done', 'na', 'notdone')
NOTE_STATUS = ('applied', 'na')
_CLEAN = re.compile(r'^\s*(?:[-*+•]\s+|\d+[.)]\s+)?')
_HEAD = re.compile(r'^receipt\s+(\S+)\s*$', re.I)
_FENCE = re.compile(r'^\s*(```|~~~)')


def _clean(line):
    line = _CLEAN.sub('', line.replace('`', '')).strip()
    return re.sub(r'^\*\*(.*)\*\*$', r'\1', line).strip()


def parse_receipt(text):
    """Returns a dict. `present` is true when a `RECEIPT <id>` line exists; `parses` when that block
    has at least one line of a known kind and no unparsed line."""
    out = {'present': False, 'parses': False, 'id': None, 'has_end': False, 'blocks_in_text': 0,
           'items': [], 'notes': [], 'blockers': [], 'flags': [], 'unparsed': []}
    lines = (text or '').splitlines()
    heads = [i for i, raw in enumerate(lines) if _HEAD.match(_clean(raw))]
    out['blocks_in_text'] = len(heads)
    if not heads:
        return out
    start = heads[-1]
    out['present'] = True
    out['id'] = _HEAD.match(_clean(lines[start])).group(1)
    for raw in lines[start + 1:]:
        if _FENCE.match(raw):
            continue
        line = _clean(raw)
        if not line:
            if out['has_end']:
                break
            continue
        if line.lower() == 'end':
            out['has_end'] = True
            break
        parts = line.split(None, 3)
        kind = parts[0].lower()
        if kind not in KINDS or len(parts) < 3:
            # Text after the block with no END: stop at the first line that is clearly prose.
            if kind not in KINDS and (out['items'] or out['notes'] or out['blockers'] or out['flags']) and len(parts) > 4:
                break
            out['unparsed'].append(line[:160])
            continue
        # `item c1 done: ...` (a colon or other mark after the status) is what Haiku and Sonnet wrote in every
        # phase 1 receipt; the product's parser accepts it, so the cross-check does too.
        ident, third = parts[1], parts[2].rstrip(':;,.')
        rest = parts[3] if len(parts) > 3 else ''
        if kind == 'item':
            if third.lower() not in ITEM_STATUS:
                out['unparsed'].append(line[:160])
                continue
            out['items'].append({'id': ident, 'status': third.lower(), 'text': rest[:120], 'text_over_120': len(rest) > 120})
        elif kind == 'note':
            if third.lower() not in NOTE_STATUS:
                out['unparsed'].append(line[:160])
                continue
            out['notes'].append({'id': ident, 'status': third.lower(), 'text': rest[:120], 'text_over_120': len(rest) > 120})
        elif kind == 'blocker':
            out['blockers'].append({'code': ident, 'target': third, 'text': rest[:120]})
        else:
            out['flags'].append({'code': ident, 'target': third, 'text': rest[:120]})
    known = len(out['items']) + len(out['notes']) + len(out['blockers']) + len(out['flags'])
    out['parses'] = known > 0 and not out['unparsed']
    return out


def loose_note_lines(text, note_id):
    """Outside any receipt block: lines of the form `note <id> applied|na ...` for one note id.
    Used by the falsifier before the receipt form exists."""
    found = []
    for raw in (text or '').splitlines():
        parts = _clean(raw).split(None, 3)
        if len(parts) >= 3 and parts[0].lower() == 'note' and parts[1] == note_id and parts[2].lower().rstrip('.,;:') in NOTE_STATUS:
            found.append({'status': parts[2].lower().rstrip('.,;:'), 'text': (parts[3] if len(parts) > 3 else '')[:120]})
    return found


SPEC_EXAMPLE = """RECEIPT r-7f3a
item o1 done node --test tests/allocation.test.ts => exit 0
item o2 notdone no check written; I am the builder
item o3 done src/orders/allocation.ts:14
item c1 done changed src/orders/allocation.ts only
item c2 done src/orders/.purpose
note nb-example-1 applied holds map keyed by findProduct(sku).sku
flag ledger-missing #allocation no situation for release() below zero
END
"""


def selftest():
    r = parse_receipt('Work done.\n\n' + SPEC_EXAMPLE)
    assert r['present'] and r['parses'] and r['has_end'] and r['id'] == 'r-7f3a', r
    assert len(r['items']) == 5 and len(r['notes']) == 1 and len(r['flags']) == 1 and not r['unparsed'], r
    assert r['items'][1] == {'id': 'o2', 'status': 'notdone', 'text': 'no check written; I am the builder', 'text_over_120': False}
    assert r['flags'][0]['code'] == 'ledger-missing' and r['flags'][0]['target'] == '#allocation'
    # bullets, backticks, upper case, a code fence, no END
    r = parse_receipt('```\n- `RECEIPT R-1`\n- ITEM o1 DONE ran it\n* Note nb-1 NA\n- blocker needs-tier o2 too many unknown files\n```')
    assert r['present'] and r['parses'] and not r['has_end'] and r['id'] == 'R-1', r
    assert r['items'][0]['status'] == 'done' and r['notes'][0]['status'] == 'na' and r['blockers'][0]['code'] == 'needs-tier', r
    # the last block wins
    r = parse_receipt('RECEIPT a\nitem o1 notdone x\nEND\nlater\nRECEIPT b\nitem o1 done y\nEND')
    assert r['id'] == 'b' and r['blocks_in_text'] == 2 and r['items'][0]['status'] == 'done', r
    # a bad status is counted, and the block does not parse
    r = parse_receipt('RECEIPT c\nitem o1 finished y\nitem o2 done z\nEND')
    assert r['present'] and not r['parses'] and len(r['unparsed']) == 1 and len(r['items']) == 1, r
    # an empty block is present and does not parse
    r = parse_receipt('RECEIPT d\nEND')
    assert r['present'] and not r['parses'], r
    # prose is not a receipt
    r = parse_receipt('## Summary\nI changed allocation.ts and ran the tests. Receipt attached below is not real.')
    assert not r['present'] and not r['parses'], r
    assert loose_note_lines('done.\n- `note nb-x na`\n', 'nb-x') == [{'status': 'na', 'text': ''}]
    assert loose_note_lines('note nb-x applied in allocation.ts', 'nb-x')[0]['status'] == 'applied'
    assert loose_note_lines('note nb-y applied', 'nb-x') == []
    print('receipt_parse selftest: 6 block cases and 3 loose-line cases pass')


if __name__ == '__main__':
    if len(sys.argv) == 2 and sys.argv[1] == '--selftest':
        selftest()
    elif len(sys.argv) == 2:
        src = sys.stdin.read() if sys.argv[1] == '-' else open(sys.argv[1]).read()
        print(json.dumps(parse_receipt(src), indent=1))
    else:
        sys.exit(__doc__)
