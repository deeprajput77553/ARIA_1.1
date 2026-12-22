import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface TerminalIconProps extends AnimatedIconProps {}

export function TerminalIcon(props: TerminalIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="terminal"
            markup={"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"3.5\"/><path class=\"tm-c\" d=\"m7.5 10 3 2.5-3 2.5\"/><path class=\"tm-u ac\" d=\"M13 15.5h3.5\"/>"}
        />
    );
}
