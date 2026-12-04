import type { CSSProperties, ReactNode } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faGithub } from '@fortawesome/free-brands-svg-icons';
import {
    faArrowUpRightFromSquare,
    faBan,
    faDownload,
    faFileLines,
    faForwardStep,
    faCheck,
    faChevronDown,
    faChevronLeft,
    faChevronRight,
    faChevronUp,
    faCircleInfo,
    faCircleUser,
    faCopy,
    faMagnifyingGlass,
    faMinus,
    faSliders,
    faTriangleExclamation,
    faXmark,
} from '@fortawesome/free-solid-svg-icons';

const iconMap: Record<string, typeof faXmark> = {
    github: faGithub,
    xmark: faXmark,
    sliders: faSliders,
    'triangle-exclamation': faTriangleExclamation,
    check: faCheck,
    minus: faMinus,
    ban: faBan,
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
    'circle-info': faCircleInfo,
    'arrow-up-right-from-square': faArrowUpRightFromSquare,
};
export interface IconProps {
    name: string;
    size?: number;
    spin?: boolean;
    className?: string;
    style?: CSSProperties;
}
export function Icon({ name, spin, style, size = 16, className }: IconProps): ReactNode {
    const icon = iconMap[name];
    if (!icon) {
        return null;
    }
    return (
        <FontAwesomeIcon
            icon={icon}
            spin={spin}
            style={{ width: size, height: size, ...style }}
            className={`pointer-events-none ${className ?? ''}`}
        />
    );
}
