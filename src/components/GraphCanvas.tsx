import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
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
import { Plus, RefreshCw } from 'lucide-react';

// nodeTypes defined at module scope to guarantee a stable reference across renders.
// Defining inside the component would recreate this object every render and cause
// React Flow to unmount/remount all nodes unnecessarily.
const nodeTypes = {
  dialogue: DialogueNode,
  monologue: MonologueNode,
  hub: HubNode,
  condition: ConditionNode,
  set: SetNode,
  jump: JumpNode,
};

// Context menu width for off-screen clamping (BUG-05)
const CONTEXT_MENU_WIDTH = 176; // w-44 = 11rem = 176px
const CONTEXT_MENU_HEIGHT = 220; // approx max height

export default function GraphCanvas() {
  // Use granular selectors to avoid subscribing to the entire store (EDGE-10)
  const activeSceneId = useProjectStore((s) => s.activeSceneId);
  const nodes = useProjectStore((s) => s.project.nodes);
  const connections = useProjectStore((s) => s.project.connections);
  const scenes = useProjectStore((s) => s.project.scenes);
  const selectedNodeId = useProjectStore((s) => s.selectedNodeId);
  const past = useProjectStore((s) => s.past);
  const addNode = useProjectStore((s) => s.addNode);
  const updateNodePosition = useProjectStore((s) => s.updateNodePosition);
  const commitNodePosition = useProjectStore((s) => s.commitNodePosition);
  const addConnection = useProjectStore((s) => s.addConnection);
  const setSelectedNodeId = useProjectStore((s) => s.setSelectedNodeId);
  const deleteNodes = useProjectStore((s) => s.deleteNodes);
  const deleteConnections = useProjectStore((s) => s.deleteConnections);
  const undo = useProjectStore((s) => s.undo);

  const reactFlowInstance = useReactFlow();
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);

  // Track where the right-click happened in flow-space coordinates
  const clickCoords = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Close context menu on Escape key (BUG-04)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuPosition(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Memoize rfNodes and rfEdges so they are only recomputed when the relevant
  // store slices change — not on every unrelated state update (EDGE-11)
  const rfNodes = useMemo(() =>
    Object.values(nodes)
      .filter((n) => n.sceneId === activeSceneId)
      .map((n) => ({
        id: n.id,
        type: n.type,
        position: { x: n.x, y: n.y },
        data: n.data,
        selected: selectedNodeId === n.id,
      })),
    [nodes, activeSceneId, selectedNodeId]
  );

  const rfEdges: Edge[] = useMemo(() =>
    connections
      .filter((c) => {
        const fromNode = nodes[c.fromNode];
        const toNode = nodes[c.toNode];
        return fromNode && toNode &&
          fromNode.sceneId === activeSceneId &&
          toNode.sceneId === activeSceneId;
      })
      .map((c) => {
        const fromNode = nodes[c.fromNode];
        let strokeColor = 'var(--color-border)';
        if (fromNode) {
          if (fromNode.type === 'dialogue') strokeColor = 'var(--color-node-dialogue)';
          else if (fromNode.type === 'monologue') strokeColor = 'var(--color-node-monologue)';
          else if (fromNode.type === 'hub') strokeColor = 'var(--color-node-hub)';
          else if (fromNode.type === 'condition') strokeColor = c.fromSlot === 'false' ? 'var(--color-node-set)' : 'var(--color-node-condition)';
          else if (fromNode.type === 'set') strokeColor = 'var(--color-node-set)';
          else if (fromNode.type === 'jump') strokeColor = 'var(--color-node-jump)';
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
      }),
    [connections, nodes, activeSceneId]
  );

  // Visual drag update only — no commit, no undo step (IMPROVEMENT-03)
  const onNodeDrag = useCallback((_event: any, node: any) => {
    updateNodePosition(node.id, node.position.x, node.position.y);
  }, [updateNodePosition]);

  // Commit final drag position to undo history on drag end (BUG-03)
  const onNodeDragStop = useCallback((_event: any, node: any) => {
    commitNodePosition(node.id, node.position.x, node.position.y);
  }, [commitNodePosition]);

  const onConnect = useCallback((params: Connection) => {
    if (params.source && params.target) {
      if (params.source === params.target) return; // Prevent self-loops
      addConnection(
        params.source,
        params.sourceHandle || 'output',
        params.target,
        params.targetHandle || 'input'
      );
    }
  }, [addConnection]);

  const onNodeClick = useCallback((_event: React.MouseEvent, node: any) => {
    setSelectedNodeId(node.id);
    setMenuPosition(null);
  }, [setSelectedNodeId]);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setMenuPosition(null);
  }, [setSelectedNodeId]);

  // Open node creation menu on right click — clamps position to window bounds (BUG-05)
  const onPaneContextMenu = useCallback((event: React.MouseEvent) => {
    event.preventDefault();

    // Clamp menu position so it never overflows the viewport (BUG-05)
    const clampedX = Math.min(event.clientX, window.innerWidth - CONTEXT_MENU_WIDTH - 8);
    const clampedY = Math.min(event.clientY, window.innerHeight - CONTEXT_MENU_HEIGHT - 8);
    setMenuPosition({ x: clampedX, y: clampedY });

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
    const nodeId = addNode(type, x, y);
    setSelectedNodeId(nodeId);
    setMenuPosition(null);
  };

  return (
    <div className="w-full h-full relative" onContextMenu={onPaneContextMenu}>
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        deleteKeyCode={['Delete', 'Backspace']}
        onNodesDelete={(deletedNodes) => {
          // Atomic bulk delete — single undo step for multi-node deletes (EDGE-08)
          deleteNodes(deletedNodes.map((n) => n.id));
        }}
        onEdgesDelete={(deletedEdges) => {
          // Atomic bulk delete — single undo step for multi-edge deletes (EDGE-07)
          deleteConnections(deletedEdges.map((e) => e.id));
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
              case 'dialogue': return '#8b5cf6';
              case 'monologue': return '#6366f1';
              case 'hub': return '#3b82f6';
              case 'condition': return '#10b981';
              case 'set': return '#f97316';
              case 'jump': return '#ec4899';
              default: return '#71717a';
            }
          }}
          nodeStrokeWidth={2}
          nodeStrokeColor={(node) => node.selected ? '#8b5cf6' : 'transparent'}
        />
        
        {/* Floating Quick Action Panel — Undo only; Save/Open live in the top navbar (IMPROVEMENT-04) */}
        <Panel position="top-left" className="flex items-center gap-2 bg-card/95 backdrop-blur-md px-3 py-2 rounded-xl border border-border shadow-xl transition-colors">
          <button 
            onClick={() => undo()} 
            disabled={past.length === 0}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg hover:bg-secondary text-foreground disabled:opacity-30 disabled:hover:bg-transparent transition-all duration-150 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 -scale-x-100" />
          </button>
        </Panel>

        <Panel position="top-right" className="flex items-center gap-2 bg-card/95 backdrop-blur-md px-4 py-2 rounded-xl border border-border shadow-xl">
          <span className="text-xs text-muted-foreground">Scene: </span>
          <span className="text-xs font-semibold text-foreground">
            {scenes[activeSceneId]?.name || "Default"}
          </span>
        </Panel>
      </ReactFlow>

      {/* Dynamic Node Creation Context Menu */}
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
