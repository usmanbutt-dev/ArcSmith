import React from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { MessageSquare, AlignLeft, GitCommit, Split, Edit3, ArrowRight, Image as ImageIcon, MapPin } from 'lucide-react';
import { useProjectStore } from '../store/projectStore.ts';
import { getAssetUrl } from '../utils/assetHelper.ts';
import type { NodeData } from '../types/project.ts';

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
export const DialogueNode = ({ data, selected }: NodeProps) => {
  const store = useProjectStore();
  const nodeData = data as unknown as NodeData;
  const character = nodeData.characterId ? store.project.characters[nodeData.characterId] : null;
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
        {nodeData.environmentId && store.project.environments[nodeData.environmentId] && (
          <div className="flex items-center gap-1 text-[9px] text-muted-foreground bg-muted/40 border border-border/50 px-2 py-0.5 rounded-md w-fit">
            <MapPin className="w-2.5 h-2.5 text-primary/75" />
            <span className="truncate max-w-[150px] font-medium">
              {store.project.environments[nodeData.environmentId].name}
            </span>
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

// Monologue Node Component
export const MonologueNode = ({ data, selected }: NodeProps) => {
  const store = useProjectStore();
  const nodeData = data as unknown as NodeData;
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
        {nodeData.environmentId && store.project.environments[nodeData.environmentId] && (
          <div className="flex items-center gap-1 text-[9px] text-muted-foreground bg-muted/40 border border-border/50 px-2 py-0.5 rounded-md w-fit">
            <MapPin className="w-2.5 h-2.5 text-primary/75" />
            <span className="truncate max-w-[150px] font-medium">
              {store.project.environments[nodeData.environmentId].name}
            </span>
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

// Hub Node Component
export const HubNode = ({ selected }: NodeProps) => {
  return (
    <div className={`w-14 h-14 rounded-full border bg-card text-card-foreground shadow-md flex items-center justify-center transition-all duration-200 ${
      selected ? 'border-primary shadow-[0_0_10px_rgba(59,130,246,0.4)] ring-2 ring-primary/20' : 'border-border'
    }`}>
      <Handle type="target" position={Position.Left} id="input" className="w-3.5 h-3.5 border-2 border-node-hub bg-node-hub" />
      <GitCommit className="w-5 h-5 text-node-hub" />
      <Handle type="source" position={Position.Right} id="output" className="w-3.5 h-3.5 border-2 border-node-hub bg-node-hub" />
    </div>
  );
};

// Condition Node Component
export const ConditionNode = ({ data, selected }: NodeProps) => {
  const store = useProjectStore();
  const nodeData = data as unknown as NodeData;
  const variable = nodeData.variableId ? store.project.variables[nodeData.variableId] : null;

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

      {/* Outgoing True / False ports */}
      <div className="flex flex-col items-end px-3 pb-3 text-[10px] text-muted-foreground gap-2 relative">
        <div className="flex items-center pr-2 h-4">
          <span>True</span>
          <Handle 
            type="source" 
            position={Position.Right} 
            id="true" 
            style={{ top: '24%' }}
            className="w-3.5 h-3.5 border-2 border-node-condition bg-node-condition" 
          />
        </div>
        <div className="flex items-center pr-2 h-4">
          <span>False</span>
          <Handle 
            type="source" 
            position={Position.Right} 
            id="false" 
            style={{ top: '76%' }}
            className="w-3.5 h-3.5 border-2 border-node-set bg-node-set" 
          />
        </div>
      </div>
    </div>
  );
};

// Set Node Component
export const SetNode = ({ data, selected }: NodeProps) => {
  const store = useProjectStore();
  const nodeData = data as unknown as NodeData;
  const variable = nodeData.variableId ? store.project.variables[nodeData.variableId] : null;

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

// Jump Node Component
export const JumpNode = ({ data, selected }: NodeProps) => {
  const store = useProjectStore();
  const nodeData = data as unknown as NodeData;
  const targetScene = nodeData.targetSceneId ? store.project.scenes[nodeData.targetSceneId] : null;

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
      
      {/* Jump Nodes do not have source handles as they break flow locally and teleport elsewhere */}
    </div>
  );
};
