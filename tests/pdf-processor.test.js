const test = require('node:test');
const assert = require('node:assert');
const {
    formatFileSize,
    estimatePagesFromText,
    parsePageRanges,
    validatePageRangeInput,
    reorderArray,
    formatSummaryBadge,
    generatePdfReportText
} = require('../pdf-processor-utils.js');

test('formatFileSize converts byte numbers to compact human-readable sizes', () => {
    assert.strictEqual(formatFileSize(0), '0 B');
    assert.strictEqual(formatFileSize(500), '500 B');
    assert.strictEqual(formatFileSize(1024), '1.0 KB');
    assert.strictEqual(formatFileSize(2048 * 1024), '2.0 MB');
    assert.strictEqual(formatFileSize(1.5 * 1024 * 1024 * 1024), '1.50 GB');
});

test('estimatePagesFromText accurately extracts page count matches', () => {
    const sample = 'some /Type /Page and /Type /Page and another /Type /Page end';
    assert.strictEqual(estimatePagesFromText(sample), 3);

    const countSample = '/Type /Pages /Count 14 /Kids [ ... ]';
    assert.strictEqual(estimatePagesFromText(countSample), 14);

    assert.strictEqual(estimatePagesFromText(''), 1);
});

test('parsePageRanges handles single pages, ranges, Arabic and English commas, and bounds', () => {
    assert.deepStrictEqual(parsePageRanges('1-3'), [1, 2, 3]);
    assert.deepStrictEqual(parsePageRanges('1-3, 5, 7-8'), [1, 2, 3, 5, 7, 8]);
    assert.deepStrictEqual(parsePageRanges('2، 4، 6'), [2, 4, 6]);
    assert.deepStrictEqual(parsePageRanges('3-1'), [1, 2, 3]); // reversed range
    assert.deepStrictEqual(parsePageRanges('1-10', 5), [1, 2, 3, 4, 5]); // clamped to maxPages
    assert.deepStrictEqual(parsePageRanges(''), []);
});

test('validatePageRangeInput returns detailed validation status and errors', () => {
    const valid = validatePageRangeInput('1-4', 10);
    assert.strictEqual(valid.isValid, true);
    assert.deepStrictEqual(valid.pages, [1, 2, 3, 4]);
    assert.strictEqual(valid.count, 4);
    assert.strictEqual(valid.error, null);

    const empty = validatePageRangeInput('', 10);
    assert.strictEqual(empty.isValid, false);
    assert.ok(empty.error);

    const outOfBounds = validatePageRangeInput('20-25', 10);
    assert.strictEqual(outOfBounds.isValid, false);
    assert.strictEqual(outOfBounds.count, 0);
});

test('reorderArray moves items correctly without mutating original array', () => {
    const original = ['A', 'B', 'C', 'D'];
    const moved = reorderArray(original, 1, 2); // move 'B' to index 2
    assert.deepStrictEqual(moved, ['A', 'C', 'B', 'D']);
    assert.deepStrictEqual(original, ['A', 'B', 'C', 'D']); // unchanged

    const movedTop = reorderArray(original, 3, 0); // move 'D' to top
    assert.deepStrictEqual(movedTop, ['D', 'A', 'B', 'C']);
});

test('formatSummaryBadge and generatePdfReportText produce formatted output', () => {
    const badge = formatSummaryBadge(3, 15, 2048 * 1024);
    assert.strictEqual(badge.fileCountText, '3 ملفات');
    assert.strictEqual(badge.pageCountText, '~15 صفحة');
    assert.strictEqual(badge.sizeText, '2.0 MB');

    const report = generatePdfReportText('split', {
        fileName: 'algebra.pdf',
        range: '1-4',
        selectedPagesCount: 4,
        totalPages: 10,
        fileSize: 1024 * 500
    });
    assert.ok(report.includes('algebra.pdf'));
    assert.ok(report.includes('[1-4]'));
    assert.ok(report.includes('500.0 KB'));
});
