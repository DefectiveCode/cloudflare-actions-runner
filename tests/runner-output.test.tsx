import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RunnerOutputView } from '../app/components/dashboard/runner-output';
import { cleanRunnerLog, exitText } from '../app/lib/runner-log';

test('runner output is kept as plain text, and a failed exit names its code', () => {
    expect(cleanRunnerLog('\x1b[32mok\x1b[0m\r\n\x00\x07done\tnow\n')).toBe('ok\ndone\tnow\n');
    expect(cleanRunnerLog('half a charac\uFFFD')).toBe('half a charac');
    expect(cleanRunnerLog('\x1b]8;;https://example.com\x07text\x1b]8;;\x07')).toBe('text');
    expect(exitText(Object.assign(new Error('exit'), { exitCode: 7 }))).toBe(
        'The container exited with code 7: GitHub no longer accepts this runner version.'
    );
    expect(exitText(Object.assign(new Error('exit'), { exitCode: 137 }))).toBe('The container exited with code 137.');
    expect(exitText(new Error('SURPASSED_TOTAL_LIMITS'))).toBe('SURPASSED_TOTAL_LIMITS');
});

test('the problem dialog shows the output and exit as text, and says so when there is none', () => {
    const markup = renderToStaticMarkup(<RunnerOutputView log="<script>Listening for Jobs" exit="The container exited with code 1." />);
    expect(markup).toContain('&lt;script&gt;Listening for Jobs');
    expect(markup).toContain('exited with code 1');
    expect(renderToStaticMarkup(<RunnerOutputView log={null} exit={null} />)).toContain('No output was kept');
});
