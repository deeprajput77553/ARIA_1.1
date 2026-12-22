import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ReadfilesIconProps extends AnimatedIconProps {}

export function ReadfilesIcon(props: ReadfilesIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="readfiles"
            markup={"<path d=\"M4 7h16M4 12h12M4 17h8\"/><rect class=\"x2-s fa\" x=\"3\" y=\"3\" width=\"2.6\" height=\"18\" rx=\"1.3\"/>"}
        />
    );
}
