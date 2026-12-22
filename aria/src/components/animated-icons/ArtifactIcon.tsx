import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ArtifactIconProps extends AnimatedIconProps {}

export function ArtifactIcon(props: ArtifactIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="artifact"
            markup={"<path class=\"x12-c\" d=\"M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3\"/><rect class=\"x12-f fa\" x=\"9\" y=\"9\" width=\"6\" height=\"6\" rx=\"1.5\"/>"}
        />
    );
}
