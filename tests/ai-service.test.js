const test = require('node:test');
const assert = require('node:assert/strict');
const AiService = require('../ai-service.js');

test('AiService exposes Nemotron 3 Ultra task profiles and composes Arabic-first prompts', () => {
    assert.equal(AiService.NVIDIA_MODEL_ID, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(AiService.TASK_PROFILES.teacher_assistant.temperature, 0.5);
    assert.equal(AiService.TASK_PROFILES.grading.temperature, 0.2);

    const sys = AiService.composeSystemPrompt('grading', 'أعد JSON فقط');
    assert.match(sys, /العربية الفصحى/);
    assert.match(sys, /أعد JSON فقط/);
});

test('AiService.ask handles missing key 503 and HTML 502 responses with clear Arabic errors', async () => {
    const origFetch = global.fetch;
    try {
        global.fetch = async () => ({
            ok: false,
            status: 503,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ code: 'MISSING_API_KEY', error: 'محرك الذكاء الاصطناعي غير مفعّل.' })
        });
        await assert.rejects(
            () => AiService.ask('اشرح الجبر', { taskProfile: 'teacher_assistant' }),
            (err) => {
                assert.equal(err.code, 'MISSING_API_KEY');
                assert.match(err.message, /NVIDIA_API_KEY/);
                return true;
            }
        );

        global.fetch = async () => ({
            ok: false,
            status: 502,
            headers: { get: () => 'text/html' },
            text: async () => '<html>Bad Gateway</html>'
        });
        await assert.rejects(
            () => AiService.ask('اشرح الجبر', { taskProfile: 'teacher_assistant' }),
            (err) => {
                assert.equal(err.status, 502);
                assert.match(err.message, /502/);
                return true;
            }
        );
    } finally {
        global.fetch = origFetch;
    }
});

test('AiService.generateQuiz strips <think> blocks before parsing JSON quiz array', async () => {
    const origFetch = global.fetch;
    try {
        global.fetch = async () => ({
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({
                ok: true,
                provider: 'nvidia-nemotron-3-ultra',
                text: '<think>reasoning [not json]</think>\n```json\n[{"q":"ما قيمة 2+2؟","options":["1","2","3","4"],"answer":3,"explanation":"2+2=4"}]\n```'
            })
        });
        const items = await AiService.generateQuiz('الحساب', 2, 'easy');
        assert.equal(Array.isArray(items), true);
        assert.equal(items.length, 1);
        assert.equal(items[0].answer, 3);
    } finally {
        global.fetch = origFetch;
    }
});
