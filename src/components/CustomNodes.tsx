import React, { useCallback } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { MessageSquare, AlignLeft, GitCommit, Split, Edit3, ArrowRight, Image as ImageIcon, MapPin } from 'lucide-react';
import { useProjectStore } from '../store/projectStore.ts';
import { getAssetUrl } from '../utils/assetHelper.ts';
import type { NodeData } from '../types/project.ts';

// Type guard to safely access NodeData fields from React Flow's untyped `data` prop.
// This replaces the unsafe `data as unknown as NodeData` cast pattern. (IMPROVEMENT-05)
function isNodeData(data: unknown): data is NodeData {
  return typeof data === 'object' && data !== null && 'title' in data;
}

// Helper component for node headers
const NodeHeader = ({ 
  icon: Icon, 
  title, 
  subtitle, 
  colorClass 
}: { 
  icon: React.ComponentType<any>; 
  title: string; 
  subtitle?: string; 
  colorClass: string;
}) => (
  <div className={`flex items-center gap-2 px-3 py-2 border-b border-border/50 bg-muted/30 rounded-t-[11px] ${colorClass}`}>
    <Icon className="w-4 h-4" />
    <div className="flex flex-col min-w-0">
      <span className="text-xs font-semibold tracking-wide uppercase truncate">{title}</span>
      {subtitle && <span className="text-[10px] text-muted-foreground truncate">{subtitle}</span>}
    </div>
  </div>
);

// Dialogue Node Component
// Uses granular store selectors to avoid re-rendering all nodes on any store
// mutation — only subscribes to the specific character and environment it needs. (EDGE-12)
export const DialogueNode = ({ data, selected }: NodeProps) => {
  const characterId = isNodeData(data) ? data.characterId : undefined;
  const environmentId = isNodeData(data) ? data.environmentId : undefined;

  // Granular selectors: only subscribe to the specific character/environment this node uses
  const character = useProjectStore(
    useCallback((s) => characterId ? s.project.characters[characterId] : null, [characterId])
  );
  const environment = useProjectStore(
    useCallback((s) => environmentId ? s.project.environments[environmentId] : null, [environmentId])
  );

  if (!isNodeData(data)) return null;
  const nodeData = data;

  const imageUrl = getAssetUrl(nodeData.portrait || (character?.portraits && character.portraits[0]));

  return (
    <div className={`w-80 rounded-xl border bg-card text-card-foreground shadow-md transition-all duration-200 relative ${
      selected ? 'border-primary shadow-[0_0_12px_rgba(139,92,246,0.3)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-dialogue bg-node-dialogue" />
      
      <NodeHeader 
        icon={MessageSquare} 
        title="Dialogue" 
        subtitle={character?.name || "No Character"} 
        colorClass="text-node-dialogue" 
      />
 
      <div className="p-3 space-y-2">
        <div className="flex gap-3">
          {imageUrl && (
            <img 
              src={imageUrl} 
              alt="Portrait" 
              className="w-28 h-28 rounded-xl object-cover border border-border bg-muted shrink-0" 
            />
          )}
          <p className="text-xs text-muted-foreground line-clamp-6 leading-relaxed">
            {nodeData.text || <em className="italic opacity-50">Empty dialogue text...</em>}
          </p>
        </div>

        {/* Environment Tag */}
        {environment && (
          <div className="flex items-center gap-1 text-[9px] text-muted-foreground bg-muted/40 border border-border/50 px-2 py-0.5 rounded-md w-fit">
            <MapPin className="w-2.5 h-2.5 text-primary/75" />
            <span className="truncate max-w-[150px] font-medium">{environment.name}</span>
          </div>
        )}

        {/* Dynamic Storyboard Preview */}
        {nodeData.imageAttachment && (
          <div className="mt-2 border border-border/50 rounded-lg overflow-hidden relative group">
            <img 
              src={getAssetUrl(nodeData.imageAttachment)} 
              alt="Storyboard preview" 
              className="w-full h-20 object-cover bg-muted" 
            />
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
              <ImageIcon className="w-4 h-4 text-white" />
            </div>
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} id="output" className="w-3.5 h-3.5 border-2 border-node-dialogue bg-node-dialogue" />
    </div>
  );
};

// Monologue Node Component (granular selectors — EDGE-12)
export const MonologueNode = ({ data, selected }: NodeProps) => {
  const environmentId = isNodeData(data) ? data.environmentId : undefined;

  const environment = useProjectStore(
    useCallback((s) => environmentId ? s.project.environments[environmentId] : null, [environmentId])
  );

  if (!isNodeData(data)) return null;
  const nodeData = data;

  return (
    <div className={`w-60 rounded-xl border bg-card text-card-foreground shadow-md transition-all duration-200 relative ${
      selected ? 'border-primary shadow-[0_0_12px_rgba(99,102,241,0.3)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-monologue bg-node-monologue" />
      
      <NodeHeader 
        icon={AlignLeft} 
        title="Monologue" 
        subtitle="Narration Block" 
        colorClass="text-node-monologue" 
      />

      <div className="p-3 space-y-2">
        <p className="text-xs text-muted-foreground line-clamp-4 leading-relaxed">
          {nodeData.text || <em className="italic opacity-50">Empty narration text...</em>}
        </p>

        {/* Environment Tag */}
        {environment && (
          <div className="flex items-center gap-1 text-[9px] text-muted-foreground bg-muted/40 border border-border/50 px-2 py-0.5 rounded-md w-fit">
            <MapPin className="w-2.5 h-2.5 text-primary/75" />
            <span className="truncate max-w-[150px] font-medium">{environment.name}</span>
          </div>
        )}

        {nodeData.imageAttachment && (
          <div className="mt-2 border border-border/50 rounded-lg overflow-hidden">
            <img 
              src={getAssetUrl(nodeData.imageAttachment)} 
              alt="Storyboard preview" 
              className="w-full h-20 object-cover bg-muted" 
            />
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} id="output" className="w-3.5 h-3.5 border-2 border-node-monologue bg-node-monologue" />
    </div>
  );
};

// Hub Node Component — true fan-out node with 3 independent output handles.
// Previously had only one 'output' handle which made it functionally identical
// to any other single-output node. Now has out-1, out-2, out-3 for branching. (EDGE-13)
export const HubNode = ({ selected }: NodeProps) => {
  return (
    <div className={`w-16 h-24 rounded-2xl border bg-card text-card-foreground shadow-md flex items-center justify-center transition-all duration-200 relative ${
      selected ? 'border-primary shadow-[0_0_10px_rgba(59,130,246,0.4)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-hub bg-node-hub" />
      <div className="flex flex-col items-center gap-0.5">
        <GitCommit className="w-5 h-5 text-node-hub" />
        <span className="text-[8px] text-muted-foreground font-semibold uppercase tracking-wider">Hub</span>
      </div>
      {/* Three independent output handles for true fan-out branching */}
      <Handle type="source" position={Position.Right} id="out-1" style={{ top: '20%' }} className="w-3 h-3 border-2 border-node-hub bg-node-hub" />
      <Handle type="source" position={Position.Right} id="out-2" style={{ top: '50%' }} className="w-3 h-3 border-2 border-node-hub bg-node-hub" />
      <Handle type="source" position={Position.Right} id="out-3" style={{ top: '80%' }} className="w-3 h-3 border-2 border-node-hub bg-node-hub" />
    </div>
  );
};

// Condition Node Component
// Fixed True/False handle positioning to use absolute pixel offsets within the node
// rather than top-% percentages that shift on variable-height content. (EDGE-14)
export const ConditionNode = ({ data, selected }: NodeProps) => {
  const variableId = isNodeData(data) ? data.variableId : undefined;

  const variable = useProjectStore(
    useCallback((s) => variableId ? s.project.variables[variableId] : null, [variableId])
  );

  if (!isNodeData(data)) return null;
  const nodeData = data;

  return (
    <div className={`w-56 rounded-xl border bg-card text-card-foreground shadow-md transition-all duration-200 relative ${
      selected ? 'border-primary shadow-[0_0_12px_rgba(16,185,129,0.3)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-condition bg-node-condition" />
      
      <NodeHeader 
        icon={Split} 
        title="Condition" 
        subtitle="Logic Gate" 
        colorClass="text-node-condition" 
      />

      <div className="p-3 text-center">
        {variable ? (
          <div className="bg-muted/50 rounded-lg px-2 py-1.5 font-mono text-[10px] text-foreground inline-block">
            {variable.name} {nodeData.conditionOperator || "=="} {String(nodeData.conditionValue ?? "true")}
          </div>
        ) : (
          <span className="text-[10px] text-muted-foreground italic">No condition set</span>
        )}
      </div>

      {/* Outgoing True / False ports — use flexbox rows so handles track their label's
          vertical position rather than relying on arbitrary % offsets (EDGE-14) */}
      <div className="flex flex-col items-end px-3 pb-3 text-[10px] text-muted-foreground gap-3">
        <div className="flex items-center gap-2 relative pr-2">
          <span className="text-node-condition font-semibold">True</span>
          <Handle 
            type="source" 
            position={Position.Right} 
            id="true"
            className="w-3.5 h-3.5 border-2 border-node-condition bg-node-condition !relative !transform-none !inset-auto" 
          />
        </div>
        <div className="flex items-center gap-2 relative pr-2">
          <span className="text-node-set font-semibold">False</span>
          <Handle 
            type="source" 
            position={Position.Right} 
            id="false"
            className="w-3.5 h-3.5 border-2 border-node-set bg-node-set !relative !transform-none !inset-auto" 
          />
        </div>
      </div>
    </div>
  );
};

// Set Node Component (granular selectors — EDGE-12)
export const SetNode = ({ data, selected }: NodeProps) => {
  const variableId = isNodeData(data) ? data.variableId : undefined;

  const variable = useProjectStore(
    useCallback((s) => variableId ? s.project.variables[variableId] : null, [variableId])
  );

  if (!isNodeData(data)) return null;
  const nodeData = data;

  return (
    <div className={`w-52 rounded-xl border bg-card text-card-foreground shadow-md transition-all duration-200 relative ${
      selected ? 'border-primary shadow-[0_0_12px_rgba(249,115,22,0.3)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-set bg-node-set" />
      
      <NodeHeader 
        icon={Edit3} 
        title="Set State" 
        subtitle="Variable Mutation" 
        colorClass="text-node-set" 
      />

      <div className="p-3 text-center">
        {variable ? (
          <div className="bg-muted/50 rounded-lg px-2 py-1.5 font-mono text-[10px] text-foreground inline-block">
            {variable.name} {nodeData.setOperator || "="} {String(nodeData.setValue ?? "true")}
          </div>
        ) : (
          <span className="text-[10px] text-muted-foreground italic">No variable modification</span>
        )}
      </div>

      <Handle type="source" position={Position.Right} id="output" className="w-3.5 h-3.5 border-2 border-node-set bg-node-set" />
    </div>
  );
};

// Jump Node Component (granular selectors — EDGE-12)
export const JumpNode = ({ data, selected }: NodeProps) => {
  const targetSceneId = isNodeData(data) ? data.targetSceneId : undefined;

  const targetScene = useProjectStore(
    useCallback((s) => targetSceneId ? s.project.scenes[targetSceneId] : null, [targetSceneId])
  );

  if (!isNodeData(data)) return null;

  return (
    <div className={`w-48 rounded-xl border bg-card text-card-foreground shadow-md transition-all duration-200 relative ${
      selected ? 'border-primary shadow-[0_0_12px_rgba(236,72,153,0.3)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-jump bg-node-jump" />
      
      <NodeHeader 
        icon={ArrowRight} 
        title="Jump Portal" 
        subtitle="Teleport Flow" 
        colorClass="text-node-jump" 
      />

      <div className="p-3 text-center">
        <span className="text-[10px] text-muted-foreground">Jump to Scene:</span>
        <div className="mt-1 font-semibold text-xs truncate max-w-full text-foreground">
          {targetScene?.name || <em className="italic opacity-50">Not Set</em>}
        </div>
      </div>
      
      {/* Jump Nodes intentionally have no source handle — they terminate local flow */}
    </div>
  );
};
