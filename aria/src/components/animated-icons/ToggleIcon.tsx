import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ToggleIconProps extends AnimatedIconProps {}

export function ToggleIcon(props: ToggleIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="toggle"
            markup={"<rect class=\"tg-t\" x=\"2.5\" y=\"7\" width=\"19\" height=\"10\" rx=\"5\"/><circle class=\"tg-k\" style=\"fill:var(--sf)\" cx=\"8\" cy=\"12\" r=\"2.6\"/>"}
        />
    );
}
