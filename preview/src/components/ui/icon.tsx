import type { CSSProperties, ReactNode } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faGithub } from '@fortawesome/free-brands-svg-icons';
import { faArrowUpRightFromSquare, faChevronRight, faServer, faSliders, faXmark } from '@fortawesome/free-solid-svg-icons';

const iconMap: Record<string, typeof faXmark> = {
    github: faGithub,
    xmark: faXmark,
    server: faServer,
    sliders: faSliders,
    'chevron-right': faChevronRight,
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
