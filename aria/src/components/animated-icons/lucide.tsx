import type { ComponentType } from 'react';
import * as Icons from './index';
import type { AnimatedIconProps } from './types';

type IconProps = AnimatedIconProps & { color?: string };
type KineticIconComponent = ComponentType<AnimatedIconProps>;

const aliases: Record<string, KineticIconComponent> = {
    Activity: Icons.AnalyzeIcon,
    ArrowLeft: Icons.ChevronLeftIcon,
    AlertCircle: Icons.ErrorIcon,
    AlertTriangle: Icons.ShieldAlertIcon,
    BatteryCharging: Icons.BatteryIcon,
    BatteryMedium: Icons.BatteryIcon,
    Blocks: Icons.ContextIcon,
    Bot: Icons.AgentIcon,
    Bug: Icons.BugIcon,
    Camera: Icons.CameraIcon,
    CalendarDays: Icons.CalendarIcon,
    Check: Icons.DoneIcon,
    CheckCircle: Icons.DoneIcon,
    CheckCircle2: Icons.DoneIcon,
    ChevronDown: Icons.ChevronDownIcon,
    ChevronLeft: Icons.ChevronLeftIcon,
    ChevronUp: Icons.ChevronUpIcon,
    ChevronsDown: Icons.ChevronDownIcon,
    Clock: Icons.ClockIcon,
    Clock3: Icons.ClockIcon,
    CloudFog: Icons.RainIcon,
    CloudRain: Icons.RainIcon,
    CloudSun: Icons.SunIcon,
    Code: Icons.CodeIcon,
    Contrast: Icons.PaletteIcon,
    Copy: Icons.CopyIcon,
    Cpu: Icons.BrainIcon,
    Database: Icons.DatabaseIcon,
    Download: Icons.DownloadIcon,
    Edit3: Icons.EditfileIcon,
    ExternalLink: Icons.ExternalLinkIcon,
    Eye: Icons.VisionIcon,
    EyeOff: Icons.VisionIcon,
    FileText: Icons.RagIcon,
    Film: Icons.ImageIcon,
    Folder: Icons.FolderIcon,
    FolderOpen: Icons.FolderIcon,
    Gauge: Icons.AnalyzeIcon,
    GitBranch: Icons.BranchIcon,
    Globe: Icons.WebsearchIcon,
    Grid3X3: Icons.ContextIcon,
    HardDrive: Icons.DatabaseIcon,
    History: Icons.HourglassIcon,
    Image: Icons.ImageIcon,
    Info: Icons.SummaryIcon,
    Layers: Icons.LayersIcon,
    Maximize2: Icons.ArtifactIcon,
    MessageSquare: Icons.ChatIcon,
    Mic: Icons.MicIcon,
    MicOff: Icons.ListenIcon,
    Monitor: Icons.VisionIcon,
    MousePointerClick: Icons.MousePointerClickIcon,
    Network: Icons.NeuralIcon,
    Orbit: Icons.AgentIcon,
    Palette: Icons.PaletteIcon,
    Play: Icons.PlayIcon,
    Plus: Icons.PlusIcon,
    Power: Icons.BatteryIcon,
    Printer: Icons.PrinterIcon,
    RefreshCw: Icons.SyncIcon,
    RotateCcw: Icons.RetryIcon,
    RotateCw: Icons.SyncIcon,
    ScanText: Icons.InsightIcon,
    ScrollText: Icons.ReadfilesIcon,
    Search: Icons.SearchIcon,
    Send: Icons.RocketIcon,
    Settings: Icons.SettingsIcon,
    Shield: Icons.ShieldIcon,
    ShieldAlert: Icons.ShieldAlertIcon,
    ShieldCheck: Icons.ShieldIcon,
    SlidersHorizontal: Icons.SettingsIcon,
    Snowflake: Icons.RainIcon,
    Sparkles: Icons.SparkleIcon,
    Square: Icons.StopIcon,
    Sun: Icons.SunIcon,
    Terminal: Icons.TerminalIcon,
    Trash2: Icons.TrashIcon,
    Type: Icons.RagIcon,
    User: Icons.UserIcon,
    Volume2: Icons.VolumeIcon,
    VolumeX: Icons.ListenIcon,
    Wifi: Icons.WifiIcon,
    WifiOff: Icons.WifiIcon,
    Workflow: Icons.FlowIcon,
    Wrench: Icons.ToolcallIcon,
    X: Icons.CloseIcon,
    XCircle: Icons.ErrorIcon,
    Zap: Icons.FlowIcon,
    ZoomIn: Icons.ZoomInIcon,
    ZoomOut: Icons.ZoomOutIcon,
    Moon: Icons.MoonIcon,
};

function makeIcon(name: keyof typeof aliases) {
    const Icon = aliases[name];
    function KineticAlias({ color, primaryColor, ...props }: IconProps) {
        return (
            <Icon
                {...props}
                primaryColor={primaryColor ?? color}
            />
        );
    }

    KineticAlias.displayName = `${name}Icon`;
    return KineticAlias;
}

export const Activity = makeIcon('Activity');
export const ArrowLeft = makeIcon('ArrowLeft');
export const AlertCircle = makeIcon('AlertCircle');
export const AlertTriangle = makeIcon('AlertTriangle');
export const BatteryCharging = makeIcon('BatteryCharging');
export const BatteryMedium = makeIcon('BatteryMedium');
export const Blocks = makeIcon('Blocks');
export const Bot = makeIcon('Bot');
export const Bug = makeIcon('Bug');
export const Camera = makeIcon('Camera');
export const CalendarDays = makeIcon('CalendarDays');
export const Check = makeIcon('Check');
export const CheckCircle = makeIcon('CheckCircle');
export const CheckCircle2 = makeIcon('CheckCircle2');
export const ChevronDown = makeIcon('ChevronDown');
export const ChevronLeft = makeIcon('ChevronLeft');
export const ChevronUp = makeIcon('ChevronUp');
export const ChevronsDown = makeIcon('ChevronsDown');
export const Clock = makeIcon('Clock');
export const Clock3 = makeIcon('Clock3');
export const CloudFog = makeIcon('CloudFog');
export const CloudRain = makeIcon('CloudRain');
export const CloudSun = makeIcon('CloudSun');
export const Code = makeIcon('Code');
export const Contrast = makeIcon('Contrast');
export const Copy = makeIcon('Copy');
export const Cpu = makeIcon('Cpu');
export const Database = makeIcon('Database');
export const Download = makeIcon('Download');
export const Edit3 = makeIcon('Edit3');
export const ExternalLink = makeIcon('ExternalLink');
export const Eye = makeIcon('Eye');
export const EyeOff = makeIcon('EyeOff');
export const FileText = makeIcon('FileText');
export const Film = makeIcon('Film');
export const Folder = makeIcon('Folder');
export const FolderOpen = makeIcon('FolderOpen');
export const Gauge = makeIcon('Gauge');
export const GitBranch = makeIcon('GitBranch');
export const Globe = makeIcon('Globe');
export const Grid3X3 = makeIcon('Grid3X3');
export const HardDrive = makeIcon('HardDrive');
export const History = makeIcon('History');
export const Image = makeIcon('Image');
export const Info = makeIcon('Info');
export const Layers = makeIcon('Layers');
export const Maximize2 = makeIcon('Maximize2');
export const MessageSquare = makeIcon('MessageSquare');
export const Mic = makeIcon('Mic');
export const MicOff = makeIcon('MicOff');
export const Monitor = makeIcon('Monitor');
export const MousePointerClick = makeIcon('MousePointerClick');
export const Network = makeIcon('Network');
export const Orbit = makeIcon('Orbit');
export const Palette = makeIcon('Palette');
export const Play = makeIcon('Play');
export const Plus = makeIcon('Plus');
export const Power = makeIcon('Power');
export const Printer = makeIcon('Printer');
export const RefreshCw = makeIcon('RefreshCw');
export const RotateCcw = makeIcon('RotateCcw');
export const RotateCw = makeIcon('RotateCw');
export const ScanText = makeIcon('ScanText');
export const ScrollText = makeIcon('ScrollText');
export const Search = makeIcon('Search');
export const Send = makeIcon('Send');
export const Settings = makeIcon('Settings');
export const Shield = makeIcon('Shield');
export const ShieldAlert = makeIcon('ShieldAlert');
export const ShieldCheck = makeIcon('ShieldCheck');
export const SlidersHorizontal = makeIcon('SlidersHorizontal');
export const Snowflake = makeIcon('Snowflake');
export const Sparkles = makeIcon('Sparkles');
export const Square = makeIcon('Square');
export const Sun = makeIcon('Sun');
export const Terminal = makeIcon('Terminal');
export const Trash2 = makeIcon('Trash2');
export const Type = makeIcon('Type');
export const User = makeIcon('User');
export const Volume2 = makeIcon('Volume2');
export const VolumeX = makeIcon('VolumeX');
export const Wifi = makeIcon('Wifi');
export const WifiOff = makeIcon('WifiOff');
export const Workflow = makeIcon('Workflow');
export const Wrench = makeIcon('Wrench');
export const X = makeIcon('X');
export const XCircle = makeIcon('XCircle');
export const Zap = makeIcon('Zap');
export const ZoomIn = makeIcon('ZoomIn');
export const ZoomOut = makeIcon('ZoomOut');
export const Moon = makeIcon('Moon');
