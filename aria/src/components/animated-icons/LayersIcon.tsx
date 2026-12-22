import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface LayersIconProps extends AnimatedIconProps {}

export function LayersIcon(props: LayersIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="layers"
            markup={"<path class=\"lyt\" d=\"M12 3 3 8l9 5 9-5z\"/><path d=\"M3 12.5l9 5 9-5\"/><path class=\"lyb ac\" d=\"M3 17l9 5 9-5\"/>"}
        />
    );
}
