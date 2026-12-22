import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DownloadIconProps extends AnimatedIconProps {}

export function DownloadIcon(props: DownloadIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="download"
            markup={"<path class=\"dl-t\" d=\"M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4\"/><path class=\"dl-a ac\" d=\"M12 4v11M8 11l4 4 4-4\"/>"}
        />
    );
}
