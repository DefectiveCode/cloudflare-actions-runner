import type { CSSProperties, ReactNode } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faGithub } from '@fortawesome/free-brands-svg-icons';
import {
    faArrowRight,
    faArrowUpRightFromSquare,
    faBan,
    faBars,
    faCheck,
    faChevronDown,
    faChevronLeft,
    faChevronRight,
    faChevronUp,
    faCircleCheck,
    faCircleInfo,
    faCirclePlay,
    faCircleUser,
    faCodeBranch,
    faCodePullRequest,
    faCopy,
    faDownload,
    faFileLines,
    faForwardStep,
    faGear,
    faMagnifyingGlass,
    faMinus,
    faSliders,
    faSpinner,
    faTriangleExclamation,
    faXmark,
} from '@fortawesome/free-solid-svg-icons';

const iconMap = {
    github: faGithub,
    xmark: faXmark,
    sliders: faSliders,
    'triangle-exclamation': faTriangleExclamation,
    check: faCheck,
    minus: faMinus,
    ban: faBan,
    bars: faBars,
    download: faDownload,
    'file-lines': faFileLines,
    'forward-step': faForwardStep,
    'chevron-down': faChevronDown,
    'chevron-left': faChevronLeft,
    'chevron-right': faChevronRight,
    'circle-user': faCircleUser,
    copy: faCopy,
    search: faMagnifyingGlass,
    'chevron-up': faChevronUp,
    'circle-check': faCircleCheck,
    'circle-info': faCircleInfo,
    'circle-play': faCirclePlay,
    'code-branch': faCodeBranch,
    'code-pull-request': faCodePullRequest,
    gear: faGear,
    spinner: faSpinner,
    'arrow-right': faArrowRight,
    'arrow-up-right-from-square': faArrowUpRightFromSquare,
} as const;

export type IconName = keyof typeof iconMap;

export interface IconProps {
    name: IconName;
    size?: number;
    spin?: boolean;
    className?: string;
    style?: CSSProperties;
}

export function Icon({ name, spin, style, size = 16, className }: IconProps): ReactNode {
    return (
        <FontAwesomeIcon
            icon={iconMap[name]}
            spin={spin}
            style={{ width: size, height: size, ...style }}
            className={`pointer-events-none ${className ?? ''}`}
        />
    );
}
