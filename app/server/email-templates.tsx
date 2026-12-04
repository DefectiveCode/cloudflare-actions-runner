import type { CSSProperties, ReactNode } from 'react';
import { Body, Button, Container, Head, Heading, Html, Img, Link, Preview, render, Section, Text, toPlainText } from 'react-email';
import { costHelp, money } from '../lib/activity';
import { productName } from '../lib/brand';
import { dateFormats } from '../lib/dates';
import { emailPaths, reportNames, type EmailLink, type LinkPurpose } from '../lib/email';
import type { ProductRelease } from '../lib/product';
import { duration, quantity } from '../lib/jobs';
import type { ReportWindow } from '../lib/schedule';
import type { JobRef, Report, Totals } from './report';

export type Content = Readonly<{ subject: string; html: string; text: string }>;

const color = {
    background: '#e8edf3',
    card: '#f8fafc',
    foreground: '#121925',
    muted: '#4f5c6d',
    border: '#cfd8e3',
    night: '#121925',
    primary: '#1b2738',
    brandRed: '#ff291e',
    success: '#0d6e63',
    destructive: '#b8231a',
};

const font = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

const text: CSSProperties = { margin: '0 0 12px', fontSize: 14, lineHeight: '22px', color: color.foreground };

const muted: CSSProperties = { ...text, fontSize: 12, lineHeight: '18px', color: color.muted };

const heading: CSSProperties = { margin: '24px 0 8px', fontSize: 16, lineHeight: '22px', color: color.foreground };

const link: CSSProperties = { color: color.primary, textDecoration: 'underline' };

const cell: CSSProperties = {
    padding: '8px 6px',
    borderBottom: `1px solid ${color.border}`,
    fontSize: 13,
    lineHeight: '18px',
    textAlign: 'left',
    verticalAlign: 'top',
};

function Band({ origin }: { origin: string }): ReactNode {
    return (
        <Section style={{ backgroundColor: color.night, borderTop: `3px solid ${color.brandRed}`, padding: '16px 24px' }}>
            <table role="presentation" cellPadding={0} cellSpacing={0}>
                <tbody>
                    <tr>
                        <td style={{ paddingRight: 12 }}>
                            <Img src={`${origin}${emailPaths.logo}`} alt="Defective Code" width={36} height={36} />
                        </td>
                        <td style={{ color: '#ffffff', fontSize: 17, fontWeight: 700 }}>{productName}</td>
                    </tr>
                </tbody>
            </table>
        </Section>
    );
}

type FrameProps = { origin: string; preview: string; title: string; unsubscribeUrl?: string; children: ReactNode };

function Frame({ origin, preview, title, unsubscribeUrl, children }: FrameProps): ReactNode {
    return (
        <Html lang="en">
            <Head>
                <meta name="viewport" content="width=device-width, initial-scale=1" />
            </Head>
            <Preview>{preview}</Preview>
            <Body style={{ margin: 0, padding: '24px 8px', backgroundColor: color.background, fontFamily: font }}>
                <Container style={{ maxWidth: 600, backgroundColor: color.card, border: `1px solid ${color.border}`, borderRadius: 12 }}>
                    <Band origin={origin} />
                    <Section style={{ padding: '8px 24px 24px' }}>
                        <Heading as="h1" style={{ margin: '16px 0 12px', fontSize: 22, lineHeight: '28px', color: color.foreground }}>
                            {title}
                        </Heading>
                        {children}
                    </Section>
                </Container>
                <Container style={{ maxWidth: 600, padding: '12px 24px' }}>
                    <Text style={muted}>
                        Sent by your own installation at{' '}
                        <Link href={origin} style={link}>
                            {new URL(origin).host}
                        </Link>
                        .
                    </Text>
                    {unsubscribeUrl && (
                        <Text style={muted}>
                            <Link href={unsubscribeUrl} style={link}>
                                Unsubscribe from these emails
                            </Link>
                        </Text>
                    )}
                </Container>
            </Body>
        </Html>
    );
}

const button: CSSProperties = {
    backgroundColor: color.primary,
    color: color.card,
    borderRadius: 6,
    padding: '10px 18px',
    fontSize: 14,
    fontWeight: 600,
};

const Action = ({ href, children }: { href: string; children: ReactNode }): ReactNode => (
    <Button href={href} style={button}>
        {children}
    </Button>
);

function DataTable({ columns, rows }: { columns: readonly string[]; rows: readonly (readonly ReactNode[])[] }): ReactNode {
    return (
        <table data-text-format="dataTable" width="100%" cellPadding={0} cellSpacing={0} style={{ borderCollapse: 'collapse' }}>
            <thead>
                <tr>
                    {columns.map((column) => (
                        <th key={column} style={{ ...cell, color: color.muted, fontWeight: 600, fontSize: 12 }}>
                            {column}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {rows.map((row, index) => (
                    <tr key={index}>
                        {row.map((value, column) => (
                            <td key={columns[column]} style={column ? cell : { ...cell, wordBreak: 'break-word' }}>
                                {value}
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

const signed = (value: number, show: (value: number) => string) => (value === 0 ? 'No change' : `${value > 0 ? '+' : '−'}${show(Math.abs(value))}`);

const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

function metrics(current: Totals, previous: Totals) {
    const count = (value: number) => String(value);
    const rate =
        current.successRate === null || previous.successRate === null
            ? '—'
            : signed(Math.round(current.successRate * 100) - Math.round(previous.successRate * 100), (points) => `${points} pts`);
    return [
        ['Jobs run', current.run, previous.run, signed(current.run - previous.run, count)],
        ['Success rate', percent(current.successRate), percent(previous.successRate), rate],
        ['Job failures', current.failed, previous.failed, signed(current.failed - previous.failed, count)],
        ['Runner problems', current.problems, previous.problems, signed(current.problems - previous.problems, count)],
        ['Estimated cost', money(current.cost), money(previous.cost), signed(current.cost - previous.cost, money)],
    ] as const;
}

type ReportProps = {
    origin: string;
    unsubscribeUrl: string;
    type: 'weekly' | 'daily';
    window: ReportWindow;
    timeZone: string;
    organization: string;
    report: Report;
};

const periodText = ({ from, to }: ReportWindow, timeZone: string) => {
    const { shortDate } = dateFormats(timeZone);
    const first = shortDate(new Date(from).toISOString());
    const last = shortDate(new Date(to - 1).toISOString());
    return first === last ? first : `${first} to ${last}`;
};

const headline = ({ run, successRate, failed, problems }: Totals) =>
    `${quantity(run, 'job')} run, ${percent(successRate)} succeeded, ${quantity(failed, 'job failure')}, ${quantity(problems, 'runner problem')}`;

function ReportEmail({ origin, unsubscribeUrl, type, window, timeZone, organization, report }: ReportProps): ReactNode {
    const { current, previous, failures, problems, slowest, recovered } = report;
    const runLink = ({ repoId, runId }: JobRef, label: string) => (
        <Link href={`${origin}/runs/${repoId}/${runId}`} style={link}>
            {label}
        </Link>
    );
    const where = (job: JobRef) => (
        <>
            {runLink(job, job.job)}
            <br />
            <span style={{ color: color.muted }}>
                {job.repository} · {job.workflow}
                {job.ref && ` · ${job.ref}`}
            </span>
        </>
    );
    const unit = type === 'weekly' ? 'week' : 'day';
    return (
        <Frame
            origin={origin}
            unsubscribeUrl={unsubscribeUrl}
            preview={headline(current)}
            title={`${type === 'weekly' ? 'Weekly' : 'Daily'} report, ${periodText(window, timeZone)}`}
        >
            <Text style={text}>
                {organization && `${organization}: `}
                {headline(current)}.
            </Text>
            <DataTable
                columns={['', `This ${unit}`, `Previous ${unit}`, 'Change']}
                rows={metrics(current, previous).map(([label, value, before, change]) => [
                    label,
                    <strong key="value">{value}</strong>,
                    before,
                    change,
                ])}
            />
            <Heading as="h2" style={heading}>
                Flaky-job signals
            </Heading>
            <DataTable
                columns={['Signal', `This ${unit}`, `Previous ${unit}`]}
                rows={[
                    ['Failed job attempts', current.failedAttempts, previous.failedAttempts],
                    ['Re-run attempts', current.reruns, previous.reruns],
                    ['Failed, then passed again on the same commit', current.recovered, previous.recovered],
                ]}
            />
            {recovered.length > 0 && (
                <>
                    <Heading as="h2" style={heading}>
                        Passed after failing
                    </Heading>
                    <DataTable columns={['Job']} rows={recovered.map((job) => [where(job)])} />
                </>
            )}
            {failures.length > 0 && (
                <>
                    <Heading as="h2" style={{ ...heading, color: color.destructive }}>
                        Job failures
                    </Heading>
                    <DataTable columns={['Job', 'Failures']} rows={failures.map((job) => [where(job), job.count])} />
                </>
            )}
            {problems.length > 0 && (
                <>
                    <Heading as="h2" style={heading}>
                        Runner problems
                    </Heading>
                    <DataTable columns={['Problem', 'Runners']} rows={problems.map(({ label, count }) => [label, count])} />
                </>
            )}
            {slowest.length > 0 && (
                <>
                    <Heading as="h2" style={heading}>
                        Slowest workflows
                    </Heading>
                    <DataTable
                        columns={['Workflow', 'Median', `Previous ${unit}`, 'Runs']}
                        rows={slowest.map((workflow) => [
                            `${workflow.repository} · ${workflow.workflow}`,
                            duration(workflow.seconds),
                            workflow.previousSeconds === null ? '—' : duration(workflow.previousSeconds),
                            workflow.runs,
                        ])}
                    />
                </>
            )}
            <Text style={{ ...muted, marginTop: 16 }}>Estimated cost: {costHelp}</Text>
            <Action href={origin}>Open the dashboard</Action>
        </Frame>
    );
}

async function content(subject: string, element: ReactNode): Promise<Content> {
    const html = await render(element);
    return { subject, html, text: toPlainText(html) };
}

export function renderReport(props: ReportProps) {
    const name = props.type === 'weekly' ? 'weekly' : 'daily';
    const owner = props.organization && `${props.organization} `;
    return content(`${owner}${name} runner report: ${periodText(props.window, props.timeZone)}`, <ReportEmail {...props} />);
}

export function renderUpgrade({ origin, release, unsubscribeUrl }: { origin: string; release: ProductRelease; unsubscribeUrl: string }) {
    const title = `${productName} ${release.version} is available`;
    return content(
        title,
        <Frame origin={origin} preview={title} title={title} unsubscribeUrl={unsubscribeUrl}>
            <Text style={text}>A newer version than the one this installation runs has been released.</Text>
            <Text style={text}>
                <Link href={release.url} style={link}>
                    Read what changed in {release.version}
                </Link>
            </Text>
            <Action href={origin}>Open the dashboard</Action>
        </Frame>
    );
}

export function renderVerification({ origin, url }: { origin: string; url: string }) {
    const title = 'Confirm your email for reports';
    return content(
        `${title} from ${productName}`,
        <Frame origin={origin} preview={title} title={title}>
            <Text style={text}>This address was entered for reports from {new URL(origin).host}. Confirm it to receive them.</Text>
            <Action href={url}>Confirm this address</Action>
            <Text style={{ ...muted, marginTop: 16 }}>The link works for 24 hours. If you did not expect this, ignore it and nothing is sent.</Text>
        </Frame>
    );
}

export function renderTest({ origin, url }: { origin: string; url?: string }) {
    const title = 'Email is working';
    return content(
        `${productName} email test`,
        <Frame origin={origin} preview={title} title={title}>
            <Text style={text}>This installation can send email. Reports are now turned on.</Text>
            {url ? (
                <>
                    <Text style={text}>Confirm this address to receive reports yourself.</Text>
                    <Action href={url}>Confirm this address</Action>
                    <Text style={{ ...muted, marginTop: 16 }}>The link works for 24 hours.</Text>
                </>
            ) : (
                <Action href={origin}>Open the dashboard</Action>
            )}
        </Frame>
    );
}

const linkPages: Record<LinkPurpose, { title: string; question: (link: EmailLink) => string; action: string; done: string; invalid: string }> = {
    verify: {
        title: 'Email for reports',
        question: ({ address }) => `Send reports from this installation to ${address}?`,
        action: 'Confirm this address',
        done: 'This address is confirmed. Choose which reports to receive on the Settings page.',
        invalid: 'It has expired or the address has changed. Save your email on the Settings page to get a new link.',
    },
    unsubscribe: {
        title: 'Unsubscribe',
        question: ({ type }) => `Stop sending “${reportNames[type!]}” to the address this link was sent to?`,
        action: 'Unsubscribe',
        done: 'You will not get these emails again. You can turn them back on from the Settings page.',
        invalid: 'Sign in and change your emails on the Settings page instead.',
    },
};

export function renderLinkPage({ origin, purpose, done, link }: { origin: string; purpose: LinkPurpose; done: boolean; link: EmailLink | null }) {
    const page = linkPages[purpose];
    return render(
        <Html lang="en">
            <Head>
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <meta name="robots" content="noindex, nofollow" />
                <title>{page.title}</title>
            </Head>
            <Body style={{ margin: 0, padding: '24px 8px', backgroundColor: color.background, fontFamily: font }}>
                <Container style={{ maxWidth: 600, backgroundColor: color.card, border: `1px solid ${color.border}`, borderRadius: 12 }}>
                    <Band origin={origin} />
                    <Section style={{ padding: '8px 24px 24px' }}>
                        <Heading as="h1" style={{ margin: '16px 0 12px', fontSize: 22, lineHeight: '28px', color: color.foreground }}>
                            {page.title}
                        </Heading>
                        <Text style={{ ...text, wordBreak: 'break-word' }}>
                            {done ? page.done : link ? page.question(link) : `This link does not work. ${page.invalid}`}
                        </Text>
                        {link && (
                            <form method="post">
                                <button type="submit" style={{ ...button, border: 0, minHeight: 44, cursor: 'pointer' }}>
                                    {page.action}
                                </button>
                            </form>
                        )}
                    </Section>
                </Container>
            </Body>
        </Html>
    );
}
