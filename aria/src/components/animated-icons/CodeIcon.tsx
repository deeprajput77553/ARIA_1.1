import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CodeIconProps extends AnimatedIconProps {}

export function CodeIcon(props: CodeIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="code"
            markup={"<path class=\"cd-l\" d=\"m8 7-5 5 5 5\"/><path class=\"cd-r\" d=\"m16 7 5 5-5 5\"/><path class=\"cd-s ac dr\" pathLength=\"1\" d=\"m14 4-4 16\"/>"}
        />
    );
}
