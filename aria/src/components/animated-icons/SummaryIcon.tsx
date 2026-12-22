import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface SummaryIconProps extends AnimatedIconProps {}

export function SummaryIcon(props: SummaryIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="summary"
            markup={"<path class=\"sx-d\" d=\"M4 5h16\"/><path class=\"sx-d\" style=\"--d:.1s\" d=\"M4 9.5h12\"/><path class=\"sx-h ac\" style=\"stroke-width:6;stroke-linecap:butt\" d=\"M4 14.5h14\"/><path d=\"M4 14.5h14\"/><path class=\"sx-d\" style=\"--d:.2s\" d=\"M4 19h9\"/><path class=\"sx-s ac\" d=\"M21 12v5M18.5 14.5h5\"/>"}
        />
    );
}
