import React, { useState, useCallback, useRef } from 'react';
import { 
  ReactFlow, 
  Background, 
  Controls, 
  MiniMap, 
  useReactFlow,
  Panel
} from '@xyflow/react';
import type { Connection, Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { useProjectStore } from '../store/projectStore.ts';
import { DialogueNode, MonologueNode, HubNode, ConditionNode, SetNode, JumpNode } from './CustomNodes.tsx';
import type { NodeType } from '../types/project.ts';
import { Plus, Save, FolderOpen, RefreshCw } from 'lucide-react';
import { saveProject, loadProject } from '../utils/fileSystem.ts';

const nodeTypes = {
  dialogue: DialogueNode,
  monologue: MonologueNode,
  hub: HubNode,
  condition: ConditionNode,
  set: SetNode,
  jump: JumpNode,
};

export default function GraphCanvas() {
  const store = useProjectStore();
  const reactFlowInstance = useReactFlow();
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  
  // Track where the double click or click happened in project space
  const clickCoords = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Map Zustand nodes to React Flow nodes for active scene
  const rfNodes = Object.values(store.project.nodes)
    .filter((n) => n.sceneId === store.activeSceneId)
    .map((n) => ({
      id: n.id,
      type: n.type,
      position: { x: n.x, y: n.y },
      data: n.data,
      selected: store.selectedNodeId === n.id,
    }));

  // Map Zustand connections to React Flow edges
  const rfEdges: Edge[] = store.project.connections
    .filter((c) => {
      // Only render connections between nodes in the active scene
      const fromNode = store.project.nodes[c.fromNode];
      const toNode = store.project.nodes[c.toNode];
      return fromNode && toNode && fromNode.sceneId === store.activeSceneId && toNode.sceneId === store.activeSceneId;
    })
    .map((c) => {
      const fromNode = store.project.nodes[c.fromNode];
      let strokeColor = 'var(--color-border)';
      if (fromNode) {
        if (fromNode.type === 'dialogue') {
          strokeColor = 'var(--color-node-dialogue)';
        } else if (fromNode.type === 'monologue') {
          strokeColor = 'var(--color-node-monologue)';
        } else if (fromNode.type === 'hub') {
          strokeColor = 'var(--color-node-hub)';
        } else if (fromNode.type === 'condition') {
          strokeColor = c.fromSlot === 'false' ? 'var(--color-node-set)' : 'var(--color-node-condition)';
        } else if (fromNode.type === 'set') {
          strokeColor = 'var(--color-node-set)';
        } else if (fromNode.type === 'jump') {
          strokeColor = 'var(--color-node-jump)';
        }
      }
      return {
        id: c.id,
        source: c.fromNode,
        sourceHandle: c.fromSlot,
        target: c.toNode,
        targetHandle: 'input',
        type: 'default',
        style: { stroke: strokeColor, strokeWidth: 3 },
        animated: true
      };
    });

  // Fixed event type signature to match React Flow OnNodeDrag expectations
  const onNodeDrag = useCallback((_event: any, node: any) => {
    store.updateNodePosition(node.id, node.position.x, node.position.y);
  }, [store]);

  const onConnect = useCallback((params: Connection) => {
    if (params.source && params.target) {
      if (params.source === params.target) return; // Prevent self-loop
      store.addConnection(
        params.source,
        params.sourceHandle || 'output',
        params.target,
        params.targetHandle || 'input'
      );
    }
  }, [store]);

  const onNodeClick = useCallback((_event: React.MouseEvent, node: any) => {
    store.setSelectedNodeId(node.id);
    setMenuPosition(null);
  }, [store]);

  const onPaneClick = useCallback(() => {
    store.setSelectedNodeId(null);
    setMenuPosition(null);
  }, [store]);

  // Open node creation menu on right click or double click
  const onPaneContextMenu = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    setMenuPosition({ x: event.clientX, y: event.clientY });
    
    // Project coordinates conversion
    if (reactFlowInstance) {
      const position = reactFlowInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      clickCoords.current = position;
    }
  }, [reactFlowInstance]);

  const handleAddNode = (type: NodeType) => {
    const { x, y } = clickCoords.current;
    const nodeId = store.addNode(type, x, y);
    store.setSelectedNodeId(nodeId);
    setMenuPosition(null);
  };

  const handleSave = async () => {
    await saveProject();
  };

  const handleLoad = async () => {
    await loadProject();
  };

  return (
    <div className="w-full h-full relative" onContextMenu={onPaneContextMenu}>
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodeDrag={onNodeDrag}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        deleteKeyCode={['Delete', 'Backspace']}
        onNodesDelete={(deletedNodes) => {
          deletedNodes.forEach(node => store.deleteNode(node.id));
        }}
        onEdgesDelete={(deletedEdges) => {
          deletedEdges.forEach(edge => store.deleteConnection(edge.id));
        }}
        fitView
      >
        <Background color="#71717a" gap={20} size={1} />
        <Controls />
        <MiniMap 
          zoomable 
          pannable 
          nodeColor={(node) => {
            switch (node.type) {
              case 'dialogue': return 'var(--color-node-dialogue)';
              case 'monologue': return 'var(--color-node-monologue)';
              case 'hub': return 'var(--color-node-hub)';
              case 'condition': return 'var(--color-node-condition)';
              case 'set': return 'var(--color-node-set)';
              case 'jump': return 'var(--color-node-jump)';
              default: return '#71717a';
            }
          }}
          nodeStrokeWidth={2}
          nodeStrokeColor={(node) => {
            return node.selected ? 'var(--color-primary)' : 'rgba(0,0,0,0.15)';
          }}
        />
        
        {/* Floating Quick Action Panel */}
        <Panel position="top-left" className="flex items-center gap-2 bg-card/95 backdrop-blur-md px-3 py-2 rounded-xl border border-border shadow-xl transition-colors">
          <button 
            onClick={handleLoad} 
            title="Open Project"
            className="p-1.5 rounded-lg hover:bg-secondary text-foreground transition-all duration-150 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
          </button>
          <button 
            onClick={handleSave} 
            title="Save Project"
            className="p-1.5 rounded-lg hover:bg-secondary text-foreground transition-all duration-150 cursor-pointer"
          >
            <Save className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-border/50 mx-1" />
          <button 
            onClick={() => store.undo()} 
            disabled={store.past.length === 0}
            title="Undo"
            className="p-1.5 rounded-lg hover:bg-secondary text-foreground disabled:opacity-30 disabled:hover:bg-transparent transition-all duration-150 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 -scale-x-100" />
          </button>
        </Panel>

        <Panel position="top-right" className="flex items-center gap-2 bg-card/95 backdrop-blur-md px-4 py-2 rounded-xl border border-border shadow-xl">
          <span className="text-xs text-muted-foreground">Scene: </span>
          <span className="text-xs font-semibold text-foreground">
            {store.project.scenes[store.activeSceneId]?.name || "Default"}
          </span>
        </Panel>
      </ReactFlow>

      {/* Dynamic Creation Context Menu */}
      {menuPosition && (
        <div 
          style={{ top: menuPosition.y, left: menuPosition.x }}
          className="fixed z-50 bg-card border border-border rounded-xl shadow-2xl p-1.5 w-44 flex flex-col gap-1 backdrop-blur-md"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Create Node
          </div>
          {(['dialogue', 'monologue', 'hub', 'condition', 'set', 'jump'] as NodeType[]).map((type) => (
            <button
              key={type}
              onClick={() => handleAddNode(type)}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs text-foreground hover:bg-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="capitalize">{type === 'set' ? 'Set State' : type}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
