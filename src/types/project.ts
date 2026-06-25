export interface Character {
  id: string;
  name: string;
  portraits: string[]; // Relative paths or filenames
  customProperties?: Record<string, string>; // Custom metadata key-value properties
}

export interface Environment {
  id: string;
  name: string;
  description: string;
  imagePath?: string; // Relative path to environment concept art or image
  customProperties?: Record<string, string>; // Custom metadata key-value properties
}

export type VariableType = 'bool' | 'int' | 'str';

export interface Variable {
  id: string;
  name: string;
  type: VariableType;
  value: boolean | number | string;
}

export interface Scene {
  id: string;
  name: string;
  color?: string;
}

export type NodeType = 'dialogue' | 'monologue' | 'hub' | 'condition' | 'set' | 'jump';

export interface NodeData {
  title: string;
  text?: string;               // Dialogue / Monologue content
  characterId?: string;        // Dialogue character
  portrait?: string;           // Dialogue character portrait filename
  environmentId?: string;      // Active environment / location reference
  audio?: string;              // Audio cue relative path
  variableId?: string;         // Variable reference (Condition/Set)
  conditionOperator?: '==' | '!=' | '>' | '<' | '>=' | '<='; // Comparison
  conditionValue?: string | number | boolean;                  // Target value
  setOperator?: '=' | '+=' | '-=' | 'toggle';                 // Mutation operator
  setValue?: string | number | boolean;                       // Mutation value
  targetSceneId?: string;      // Jump destination scene
  targetNodeId?: string;       // Jump destination node
  imageAttachment?: string;    // Storyboard/concept art thumbnail relative path
}

export interface ArcNode {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  data: NodeData;
  sceneId: string;
}

export interface ArcConnection {
  id: string;
  fromNode: string;
  fromSlot: string;
  toNode: string;
  toSlot: string;
}

export interface ProjectData {
  title: string;
  description: string;
  entryNodeId: string | null;
  characters: Record<string, Character>;
  environments: Record<string, Environment>; // New environment registry
  variables: Record<string, Variable>;
  scenes: Record<string, Scene>;
  nodes: Record<string, ArcNode>;
  connections: ArcConnection[];
  assets: string[]; // Relative paths of media assets
}
