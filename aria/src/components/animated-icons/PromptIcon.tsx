import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PromptIconProps extends AnimatedIconProps {}

export function PromptIcon(props: PromptIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="prompt"
            markup={"<rect x=\"3\" y=\"7\" width=\"18\" height=\"10\" rx=\"5\"/><path class=\"pr-t\" d=\"M7.5 12h5\"/><path class=\"pr-c ac\" d=\"M15 10v4\"/>"}
        />
    );
}
