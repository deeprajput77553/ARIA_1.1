import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MoonIconProps extends AnimatedIconProps {}

export function MoonIcon(props: MoonIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="moon"
            markup={"<g class=\"mng\"><path d=\"M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z\"/></g><path class=\"mns ac\" d=\"M17 3v3M15.5 4.5h3\"/><path class=\"mns ac\" style=\"--d:.4s\" d=\"M20.5 8.5v2M19.5 9.5h2\"/>"}
        />
    );
}
