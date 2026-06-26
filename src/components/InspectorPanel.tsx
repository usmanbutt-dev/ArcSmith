import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useProjectStore } from '../store/projectStore.ts';
import type { 
  VariableType
} from '../types/project.ts';
import { 
  Settings, 
  Users, 
  Layers, 
  Database, 
  FileImage, 
  Plus, 
  Trash2, 
  Upload, 
  Image as ImageIcon,
  Check,
  X,
  Edit2,
  MapPin,
  Info
} from 'lucide-react';
import { importAsset } from '../utils/fileSystem.ts';
import { getAssetUrl } from '../utils/assetHelper.ts';

type TabType = 'active-node' | 'project' | 'scenes' | 'characters' | 'environments' | 'variables' | 'assets';

export default function InspectorPanel() {
  const store = useProjectStore();
  const [activeTab, setActiveTab] = useState<TabType>('active-node');
  
  // Local creation states
  const [newCharName, setNewCharName] = useState('');
  const [newVarName, setNewVarName] = useState('');
  const [newVarType, setNewVarType] = useState<VariableType>('bool');
  const [newVarVal, setNewVarVal] = useState('false');
  const [newSceneName, setNewSceneName] = useState('');
  const [newSceneColor, setNewSceneColor] = useState('#8b5cf6');
  const [newEnvName, setNewEnvName] = useState('');

  // Inline editing states
  const [editingVarId, setEditingVarId] = useState<string | null>(null);
  const [editVarName, setEditVarName] = useState('');
  const [editVarType, setEditVarType] = useState<VariableType>('bool');
  const [editVarVal, setEditVarVal] = useState('');

  const [editingCharId, setEditingCharId] = useState<string | null>(null);
  const [editCharName, setEditCharName] = useState('');

  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [editSceneName, setEditSceneName] = useState('');
  const [editSceneColor, setEditSceneColor] = useState('#8b5cf6');

  const [editingEnvId, setEditingEnvId] = useState<string | null>(null);
  const [editEnvName, setEditEnvName] = useState('');

  // Controlled metadata input state replacing document.getElementById (BUG-06)
  const [newCharPropKey, setNewCharPropKey] = useState<Record<string, string>>({});
  const [newCharPropVal, setNewCharPropVal] = useState<Record<string, string>>({});
  const [newEnvPropKey, setNewEnvPropKey] = useState<Record<string, string>>({});
  const [newEnvPropVal, setNewEnvPropVal] = useState<Record<string, string>>({});

  // Inline error toast state replacing alert() calls (EDGE-17)
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showError = useCallback((msg: string) => {
    setErrorMsg(msg);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setErrorMsg(null), 3500);
  }, []);

  // Local text states for node fields — committed onBlur to avoid per-keystroke undo (EDGE-16)
  const [localNodeTitle, setLocalNodeTitle] = useState('');
  const [localNodeText, setLocalNodeText] = useState('');
  const [localProjectTitle, setLocalProjectTitle] = useState(store.project.title);
  const [localProjectDesc, setLocalProjectDesc] = useState(store.project.description);
  // Environment description local state keyed by env ID (EDGE-18)
  const [localEnvDesc, setLocalEnvDesc] = useState<Record<string, string>>({});

  const selectedNode = store.selectedNodeId ? store.project.nodes[store.selectedNodeId] : null;

  // Sync local node text states when a different node is selected (EDGE-16)
  const prevSelectedNodeIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (selectedNode) {
      setLocalNodeTitle(selectedNode.data.title ?? '');
      setLocalNodeText(selectedNode.data.text ?? '');
    }
  }, [selectedNode?.id]);

  // Sync project title/desc from store (e.g. when updated via API) (EDGE-16)
  useEffect(() => {
    setLocalProjectTitle(store.project.title);
    setLocalProjectDesc(store.project.description);
  }, [store.project.title, store.project.description]);

  // Sync environment description local states (EDGE-18)
  useEffect(() => {
    const descs: Record<string, string> = {};
    Object.values(store.project.environments || {}).forEach(env => {
      // Only initialise if not already in local state (preserves in-progress edits)
      if (!(env.id in localEnvDesc)) {
        descs[env.id] = env.description;
      }
    });
    if (Object.keys(descs).length > 0) {
      setLocalEnvDesc(prev => ({ ...descs, ...prev }));
    }
  }, [Object.keys(store.project.environments || {}).join(',')]);

  // Auto-switch to node tab only when transitioning from NO selection to a selection.
  // This prevents tab-switching when a user intentionally navigates to Characters/Variables
  // tab while a node is already selected. (IMPROVEMENT-06)
  useEffect(() => {
    if (selectedNode && prevSelectedNodeIdRef.current === null) {
      setActiveTab('active-node');
    }
    prevSelectedNodeIdRef.current = store.selectedNodeId;
  }, [store.selectedNodeId]);

  const handleImportAsset = async () => {
    await importAsset();
  };

  // --- Character Handlers ---
  const addCharacter = () => {
    if (!newCharName.trim()) return;
    const success = store.addCharacter(newCharName.trim());
    if (success) {
      setNewCharName('');
    } else {
      showError("A character with this name already exists!");
    }
  };

  const handleStartEditChar = (id: string, name: string) => {
    setEditingCharId(id);
    setEditCharName(name);
  };

  const handleSaveChar = (id: string, char: any) => {
    if (!editCharName.trim()) return;
    const success = store.updateCharacter(id, editCharName.trim(), char.portraits, char.customProperties);
    if (success) {
      setEditingCharId(null);
    } else {
      showError("A character with this name already exists!");
    }
  };

  // --- Environment Handlers ---
  const addEnvironment = () => {
    if (!newEnvName.trim()) return;
    const success = store.addEnvironment(newEnvName.trim());
    if (success) {
      setNewEnvName('');
    } else {
      showError("An environment with this name already exists!");
    }
  };

  const handleStartEditEnv = (id: string, name: string) => {
    setEditingEnvId(id);
    setEditEnvName(name);
  };

  const handleSaveEnv = (id: string) => {
    if (!editEnvName.trim()) return;
    const env = store.project.environments[id];
    if (env) {
      const success = store.updateEnvironment(id, editEnvName.trim(), env.description, env.imagePath, env.customProperties);
      if (success) {
        setEditingEnvId(null);
      } else {
        showError("An environment with this name already exists!");
      }
    }
  };

  // --- Variable Handlers ---
  const addVariable = () => {
    if (!newVarName.trim()) return;
    let typedVal: boolean | number | string = false;
    if (newVarType === 'int') typedVal = Number(newVarVal) || 0;
    else if (newVarType === 'str') typedVal = newVarVal;
    else typedVal = newVarVal === 'true';

    const success = store.addVariable(newVarName.trim(), newVarType, typedVal);
    if (success) {
      setNewVarName('');
      setNewVarVal('false');
    } else {
      showError("A variable with this name already exists!");
    }
  };

  const handleStartEditVar = (id: string, name: string, type: VariableType, val: any) => {
    setEditingVarId(id);
    setEditVarName(name);
    setEditVarType(type);
    setEditVarVal(String(val));
  };

  const handleSaveVariable = (id: string) => {
    if (!editVarName.trim()) return;
    let typedVal: boolean | number | string = false;
    if (editVarType === 'int') typedVal = Number(editVarVal) || 0;
    else if (editVarType === 'str') typedVal = editVarVal;
    else typedVal = editVarVal === 'true';

    const success = store.updateVariable(id, editVarName.trim(), editVarType, typedVal);
    if (success) {
      setEditingVarId(null);
    } else {
      showError("A variable with this name already exists!");
    }
  };

  // --- Scene Handlers ---
  const addScene = () => {
    if (!newSceneName.trim()) return;
    const success = store.addScene(newSceneName.trim(), newSceneColor);
    if (success) {
      setNewSceneName('');
    } else {
      showError("A scene with this name already exists!");
    }
  };

  const handleStartEditScene = (id: string, name: string, color?: string) => {
    setEditingSceneId(id);
    setEditSceneName(name);
    setEditSceneColor(color || '#8b5cf6');
  };

  const handleSaveScene = (id: string) => {
    if (!editSceneName.trim()) return;
    const success = store.updateScene(id, editSceneName.trim(), editSceneColor);
    if (success) {
      setEditingSceneId(null);
    } else {
      showError("A scene with this name already exists!");
    }
  };

  // Detect if the selected node has a variableId pointing to a deleted variable (BUG-07)
  const hasStaleVariableRef = selectedNode?.data.variableId
    ? !store.project.variables[selectedNode.data.variableId]
    : false;
  const activeNodeVar = (selectedNode && selectedNode.data.variableId && !hasStaleVariableRef)
    ? store.project.variables[selectedNode.data.variableId]
    : null;

  // Image-extension filter for asset selectors (EDGE-20)
  const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
  const imageAssets = store.project.assets.filter(a => {
    const ext = a.split('.').pop()?.toLowerCase() ?? '';
    return IMAGE_EXTENSIONS.includes(ext);
  });

  return (
    <div className="inspector-panel w-80 border-l border-border bg-card text-card-foreground flex flex-col h-full select-none shadow-[-4px_0_20px_rgba(0,0,0,0.03)] dark:shadow-none">
      {/* Inline error toast — replaces alert() (EDGE-17) */}
      {errorMsg && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-destructive/15 border border-destructive/30 text-destructive text-xs font-medium flex items-center gap-2 animate-pulse">
          <X className="w-3.5 h-3.5 shrink-0" />
          {errorMsg}
        </div>
      )}
      {/* Tabs Headers */}
      <div className="flex border-b border-border bg-muted/65 overflow-x-auto shrink-0 scrollbar-none">
        {(
          [
            { id: 'active-node', icon: Settings, label: 'Node Info' },
            { id: 'project', icon: Info, label: 'Project' },
            { id: 'scenes', icon: Layers, label: 'Scenes' },
            { id: 'characters', icon: Users, label: 'Cast' },
            { id: 'environments', icon: MapPin, label: 'Environments' },
            { id: 'variables', icon: Database, label: 'State' },
            { id: 'assets', icon: FileImage, label: 'Assets' }
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            title={tab.label}
            className={`px-3.5 py-3 flex items-center justify-center border-b-2 text-xs transition-all duration-150 cursor-pointer shrink-0 ${
              activeTab === tab.id
                ? 'border-primary text-primary font-medium bg-card'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <tab.icon className="w-4 h-4" />
          </button>
        ))}
      </div>

      {/* Tabs Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* TAB 1: ACTIVE NODE PROPERTIES */}
        {activeTab === 'active-node' && (
          <div className="space-y-4">
            {selectedNode ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Node: {selectedNode.type}
                  </span>
                  <button 
                    onClick={() => store.deleteNode(selectedNode.id)}
                    className="p-1 rounded text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                    title="Delete Node"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Node Title — local state + onBlur to avoid per-keystroke undo entries (EDGE-16) */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Node Title</label>
                  <input
                    type="text"
                    value={localNodeTitle}
                    onChange={(e) => setLocalNodeTitle(e.target.value)}
                    onBlur={() => store.updateNodeData(selectedNode.id, { title: localNodeTitle })}
                    className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                {/* --- Dialogue/Monologue text --- */}
                {(selectedNode.type === 'dialogue' || selectedNode.type === 'monologue') && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Dialogue Text</label>
                    <textarea
                      rows={4}
                      value={localNodeText}
                      onChange={(e) => setLocalNodeText(e.target.value)}
                      onBlur={() => store.updateNodeData(selectedNode.id, { text: localNodeText })}
                      placeholder="Write dialogue line here..."
                      className="w-full bg-input-bg border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none leading-relaxed"
                    />
                  </div>
                )}

                {/* --- Dialogue Character & Portrait --- */}
                {selectedNode.type === 'dialogue' && (
                  <>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Speaking Character</label>
                      <select
                        value={selectedNode.data.characterId || ''}
                        onChange={(e) => {
                          const charId = e.target.value || undefined;
                          store.updateNodeData(selectedNode.id, { characterId: charId, portrait: undefined });
                        }}
                        className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">No Character / Narrator</option>
                        {Object.values(store.project.characters).map((char) => (
                          <option key={char.id} value={char.id}>{char.name}</option>
                        ))}
                      </select>
                    </div>

                    {selectedNode.data.characterId && (
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-muted-foreground uppercase">Portrait State</label>
                        <select
                          value={selectedNode.data.portrait || ''}
                          onChange={(e) => store.updateNodeData(selectedNode.id, { portrait: e.target.value || undefined })}
                          className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        >
                          <option value="">Select Portrait...</option>
                          {store.project.characters[selectedNode.data.characterId]?.portraits.map((p) => {
                            const name = p.split('/').pop() || p;
                            return <option key={p} value={p}>{name}</option>;
                          })}
                        </select>
                      </div>
                    )}
                  </>
                )}

                {/* --- Location / Environment reference --- */}
                {(selectedNode.type === 'dialogue' || selectedNode.type === 'monologue') && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> Location / Environment
                    </label>
                    <select
                      value={selectedNode.data.environmentId || ''}
                      onChange={(e) => store.updateNodeData(selectedNode.id, { environmentId: e.target.value || undefined })}
                      className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">Select Environment...</option>
                      {Object.values(store.project.environments || {}).map((env) => (
                        <option key={env.id} value={env.id}>{env.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* --- Condition Operator & Value --- */}
                {selectedNode.type === 'condition' && (
                  <>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Check Variable</label>
                      <select
                        value={selectedNode.data.variableId || ''}
                        onChange={(e) => {
                          const vId = e.target.value || undefined;
                          const selectedVar = vId ? store.project.variables[vId] : null;
                          // Reset operator/value on variable change
                          store.updateNodeData(selectedNode.id, { 
                            variableId: vId,
                            conditionOperator: '==',
                            conditionValue: selectedVar?.type === 'bool' ? true : selectedVar?.type === 'int' ? 0 : ''
                          });
                        }}
                        className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">Select Variable...</option>
                        {Object.values(store.project.variables).map((v) => (
                          <option key={v.id} value={v.id}>{v.name} ({v.type})</option>
                        ))}
                      </select>
                    </div>

                    {/* Stale variable warning: show if variableId is set but variable was deleted (BUG-07) */}
                    {hasStaleVariableRef && (
                      <div className="flex items-center gap-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 text-[10px] font-medium">
                        <span>⚠</span>
                        <span>Referenced variable was deleted. Please re-select a variable.</span>
                      </div>
                    )}
                    {activeNodeVar && (
                      <div className="grid grid-cols-2 gap-2 animate-fadeIn">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-muted-foreground uppercase">Operator</label>
                          <select
                            value={selectedNode.data.conditionOperator || '=='}
                            onChange={(e) => store.updateNodeData(selectedNode.id, { conditionOperator: e.target.value as any })}
                            className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            <option value="==">==</option>
                            <option value="!=">!=</option>
                            {activeNodeVar.type === 'int' && (
                              <>
                                <option value=">">&gt;</option>
                                <option value="<">&lt;</option>
                                <option value=">=">&gt;=</option>
                                <option value="<=">&lt;=</option>
                              </>
                            )}
                          </select>
                        </div>
                        
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-muted-foreground uppercase">Value</label>
                          {activeNodeVar.type === 'bool' ? (
                            <select
                              value={String(selectedNode.data.conditionValue ?? true)}
                              onChange={(e) => {
                                const val = e.target.value === 'true';
                                store.updateNodeData(selectedNode.id, { conditionValue: val });
                              }}
                              className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            >
                              <option value="true">True</option>
                              <option value="false">False</option>
                            </select>
                          ) : activeNodeVar.type === 'int' ? (
                            <input
                              type="number"
                              value={Number(selectedNode.data.conditionValue ?? 0)}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                store.updateNodeData(selectedNode.id, { conditionValue: val });
                              }}
                              className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          ) : (
                            <input
                              type="text"
                              value={String(selectedNode.data.conditionValue ?? '')}
                              onChange={(e) => {
                                store.updateNodeData(selectedNode.id, { conditionValue: e.target.value });
                              }}
                              className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* --- Set / Mutator variables --- */}
                {selectedNode.type === 'set' && (
                  <>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Modify Variable</label>
                      <select
                        value={selectedNode.data.variableId || ''}
                        onChange={(e) => {
                          const vId = e.target.value || undefined;
                          const selectedVar = vId ? store.project.variables[vId] : null;
                          store.updateNodeData(selectedNode.id, { 
                            variableId: vId,
                            setOperator: '=',
                            setValue: selectedVar?.type === 'bool' ? true : selectedVar?.type === 'int' ? 0 : ''
                          });
                        }}
                        className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">Select Variable...</option>
                        {Object.values(store.project.variables).map((v) => (
                          <option key={v.id} value={v.id}>{v.name} ({v.type})</option>
                        ))}
                      </select>
                    </div>

                    {activeNodeVar && (
                      <div className="grid grid-cols-2 gap-2 animate-fadeIn">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-muted-foreground uppercase">Operation</label>
                          <select
                            value={selectedNode.data.setOperator || '='}
                            onChange={(e) => {
                              const op = e.target.value as any;
                              store.updateNodeData(selectedNode.id, { 
                                setOperator: op,
                                setValue: op === 'toggle' ? undefined : (activeNodeVar.type === 'bool' ? true : activeNodeVar.type === 'int' ? 0 : '')
                              });
                            }}
                            className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            <option value="=">=</option>
                            {activeNodeVar.type === 'int' && (
                              <>
                                <option value="+=">+=</option>
                                <option value="-=">-=</option>
                              </>
                            )}
                            {activeNodeVar.type === 'bool' && (
                              <option value="toggle">Toggle</option>
                            )}
                          </select>
                        </div>
                        
                        {selectedNode.data.setOperator !== 'toggle' && (
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-muted-foreground uppercase">Value</label>
                            {activeNodeVar.type === 'bool' ? (
                              <select
                                value={String(selectedNode.data.setValue ?? true)}
                                onChange={(e) => {
                                  const val = e.target.value === 'true';
                                  store.updateNodeData(selectedNode.id, { setValue: val });
                                }}
                                className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                              >
                                <option value="true">True</option>
                                <option value="false">False</option>
                              </select>
                            ) : activeNodeVar.type === 'int' ? (
                              <input
                                type="number"
                                value={Number(selectedNode.data.setValue ?? 0)}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 0;
                                  store.updateNodeData(selectedNode.id, { setValue: val });
                                }}
                                className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                              />
                            ) : (
                              <input
                                type="text"
                                value={String(selectedNode.data.setValue ?? '')}
                                onChange={(e) => {
                                  store.updateNodeData(selectedNode.id, { setValue: e.target.value });
                                }}
                                className="w-full bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* --- Jump portal configuration --- */}
                {selectedNode.type === 'jump' && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Target Scene</label>
                    <select
                      value={selectedNode.data.targetSceneId || ''}
                      onChange={(e) => store.updateNodeData(selectedNode.id, { targetSceneId: e.target.value || undefined })}
                      className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">Select Scene...</option>
                      {Object.values(store.project.scenes).map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                  {/* --- Storyboard / Node Attachment — image-only assets (EDGE-20) --- */}
                  {selectedNode.type !== 'jump' && selectedNode.type !== 'hub' && (
                    <div className="space-y-1 pt-2 border-t border-border/50">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase flex items-center gap-1">
                        <ImageIcon className="w-3.5 h-3.5" /> Storyboard Image
                      </label>
                      <select
                        value={selectedNode.data.imageAttachment || ''}
                        onChange={(e) => store.updateNodeData(selectedNode.id, { imageAttachment: e.target.value || undefined })}
                        className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">Attach Image...</option>
                        {imageAssets.map((asset) => {
                          const name = asset.split('/').pop() || asset;
                          return <option key={asset} value={asset}>{name}</option>;
                        })}
                      </select>
                    </div>
                  )}

                {/* Set Entry Point */}
                <div className="pt-3 border-t border-border/50">
                  <button
                    onClick={() => store.setEntryNode(
                      store.project.entryNodeId === selectedNode.id ? null : selectedNode.id
                    )}
                    className={`w-full text-xs font-semibold py-2 px-3 rounded-lg border flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      store.project.entryNodeId === selectedNode.id
                        ? 'bg-primary/10 border-primary text-primary font-medium'
                        : 'bg-input-bg border-border text-foreground hover:bg-secondary'
                    }`}
                  >
                    {store.project.entryNodeId === selectedNode.id ? (
                      <>
                        <Check className="w-4 h-4" /> Entry Point
                      </>
                    ) : (
                      'Set as Start Node'
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* If no node is selected, show placeholder */
              <div className="flex flex-col items-center justify-center py-20 text-center space-y-2">
                <Settings className="w-8 h-8 text-muted-foreground/45 animate-pulse" />
                <span className="text-xs font-semibold text-muted-foreground">No node selected</span>
                <span className="text-[10px] text-muted-foreground/75 px-6 leading-relaxed">
                  Select any node on the graph canvas to configure dialogue lines, conditions, variables, or jumps.
                </span>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: GENERAL PROJECT SETTINGS */}
        {activeTab === 'project' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Project Properties</span>
            </div>
            
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-muted-foreground uppercase">Project Title</label>
              <input
                type="text"
                value={localProjectTitle}
                onChange={(e) => setLocalProjectTitle(e.target.value)}
                onBlur={() => store.updateProjectMeta(localProjectTitle, store.project.description)}
                className="w-full bg-input-bg border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-muted-foreground uppercase">Description</label>
              <textarea
                rows={4}
                value={localProjectDesc}
                onChange={(e) => setLocalProjectDesc(e.target.value)}
                onBlur={() => store.updateProjectMeta(store.project.title, localProjectDesc)}
                className="w-full bg-input-bg border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none leading-relaxed"
              />
            </div>

            <div className="p-3 bg-secondary/30 border border-border/50 rounded-xl space-y-2">
              <div className="flex justify-between text-[10px] text-muted-foreground font-semibold">
                <span>Active Scene Nodes:</span>
                <span className="text-foreground">
                  {Object.values(store.project.nodes).filter(n => n.sceneId === store.activeSceneId).length}
                </span>
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground font-semibold">
                <span>Total Nodes:</span>
                <span className="text-foreground">{Object.keys(store.project.nodes).length}</span>
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground font-semibold">
                <span>Variables Loaded:</span>
                <span className="text-foreground">{Object.keys(store.project.variables).length}</span>
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground font-semibold">
                <span>Environments Configured:</span>
                <span className="text-foreground">{Object.keys(store.project.environments || {}).length}</span>
              </div>
            </div>

            {/* AI API Info Box */}
            <div className="p-3.5 bg-primary/5 border border-primary/20 rounded-xl space-y-1">
              <span className="text-[10px] font-bold text-primary uppercase tracking-wider block">Local Agent API Enabled</span>
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                ArcSmith is listening on <code className="font-mono text-primary bg-primary/5 px-1 py-0.5 rounded">http://localhost:14230</code>.
                External LLM or AI coding agents can query <code className="font-mono text-foreground">GET /api/project</code> or overwrite the project tree with <code className="font-mono text-foreground">POST /api/project</code>.
              </p>
            </div>
          </div>
        )}

        {/* TAB 3: SCENE NAVIGATOR */}
        {activeTab === 'scenes' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Story Scenes</span>
            </div>

            {/* Create Scene — Enter key submits (EDGE-19) */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="New scene..."
                value={newSceneName}
                onChange={(e) => setNewSceneName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addScene()}
                className="flex-1 min-w-0 bg-input-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <input 
                type="color" 
                value={newSceneColor}
                onChange={(e) => setNewSceneColor(e.target.value)}
                className="w-8 h-8 rounded border border-border bg-transparent p-0 cursor-pointer overflow-hidden inline-block"
              />
              <button 
                onClick={addScene}
                className="p-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer flex items-center justify-center shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Scenes List */}
            <div className="space-y-1.5">
              {Object.values(store.project.scenes).map((s) => (
                <div key={s.id} className="group flex flex-col p-1.5 bg-input-bg border border-border rounded-lg transition-all">
                  {editingSceneId === s.id ? (
                    /* Inline Scene Editor */
                    <div className="space-y-2 p-1">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={editSceneName}
                          onChange={(e) => setEditSceneName(e.target.value)}
                          className="flex-1 min-w-0 bg-input-bg border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                        <input 
                          type="color" 
                          value={editSceneColor}
                          onChange={(e) => setEditSceneColor(e.target.value)}
                          className="w-7 h-7 rounded border border-border bg-transparent p-0 cursor-pointer overflow-hidden"
                        />
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button 
                          onClick={() => setEditingSceneId(null)}
                          className="px-2.5 py-1 rounded bg-secondary text-[10px] text-foreground hover:opacity-95 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={() => handleSaveScene(s.id)}
                          className="px-2.5 py-1 rounded bg-primary text-[10px] text-primary-foreground hover:opacity-95 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Static Scene Display */
                    <div 
                      onClick={() => store.setActiveSceneId(s.id)}
                      className={`flex items-center justify-between p-1.5 rounded-md text-xs cursor-pointer ${
                        store.activeSceneId === s.id ? 'text-primary font-semibold' : 'text-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span 
                          style={{ backgroundColor: s.color || '#8b5cf6' }}
                          className="w-2.5 h-2.5 rounded-full shrink-0" 
                        />
                        <span className="truncate">{s.name}</span>
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity shrink-0">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartEditScene(s.id, s.name, s.color);
                          }}
                          className="p-1 rounded text-muted-foreground hover:bg-secondary transition-colors"
                          title="Rename Scene"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        {Object.keys(store.project.scenes).length > 1 && (
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm("Are you sure you want to delete this scene? All nodes inside it will be permanently deleted.")) {
                                store.deleteScene(s.id);
                              }
                            }}
                            className="p-1 rounded text-destructive hover:bg-destructive/10 transition-colors"
                            title="Delete Scene"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: CAST / CHARACTERS */}
        {activeTab === 'characters' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Character Cast</span>
            </div>

            {/* Create Character — Enter key submits (EDGE-19) */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Character name..."
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addCharacter()}
                className="flex-1 min-w-0 bg-input-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button 
                onClick={addCharacter}
                className="p-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Characters List */}
            <div className="space-y-3">
              {Object.values(store.project.characters).map((char) => (
                <div key={char.id} className="group p-3 bg-secondary/25 border border-border rounded-xl space-y-2 relative transition-all">
                  {editingCharId === char.id ? (
                    /* Inline Character Rename */
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-muted-foreground uppercase">Rename Character</label>
                        <input
                          type="text"
                          value={editCharName}
                          onChange={(e) => setEditCharName(e.target.value)}
                          className="w-full bg-input-bg border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button 
                          onClick={() => setEditingCharId(null)}
                          className="px-2.5 py-1 rounded bg-secondary text-[10px] text-foreground hover:opacity-95 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={() => handleSaveChar(char.id, char)}
                          className="px-2.5 py-1 rounded bg-primary text-[10px] text-primary-foreground hover:opacity-95 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Character Info & Portraits */
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-foreground">{char.name}</span>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity shrink-0">
                          <button 
                            onClick={() => handleStartEditChar(char.id, char.name)}
                            className="p-1 rounded text-muted-foreground hover:bg-secondary transition-colors"
                            title="Rename Character"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={() => store.deleteCharacter(char.id)}
                            className="text-destructive hover:bg-destructive/10 p-1 rounded transition-colors"
                            title="Delete Character"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Character Portraits Binder */}
                      <div className="space-y-1">
                        <span className="text-[9px] font-bold text-muted-foreground uppercase">Associated Portraits</span>
                        <div className="flex flex-wrap gap-1">
                          {char.portraits.map((p) => {
                            const name = p.split('/').pop() || p;
                            return (
                              <div key={p} className="flex items-center gap-1 bg-input-bg border border-border pl-2 pr-1 py-0.5 rounded text-[10px] text-foreground max-w-full">
                                <span className="truncate">{name}</span>
                                <button 
                                  onClick={() => store.updateCharacter(
                                    char.id, 
                                    char.name, 
                                    char.portraits.filter(pPath => pPath !== p),
                                    char.customProperties
                                  )}
                                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                        
                        {/* Add Portrait to character — image-only assets (EDGE-20) */}
                        <select
                          value=""
                          onChange={(e) => {
                            if (!e.target.value) return;
                            if (!char.portraits.includes(e.target.value)) {
                              store.updateCharacter(char.id, char.name, [...char.portraits, e.target.value], char.customProperties);
                            }
                          }}
                          className="w-full bg-input-bg border border-border rounded-lg px-2 py-1 text-[10px] text-muted-foreground mt-1"
                        >
                          <option value="">+ Bind Portrait Asset...</option>
                          {imageAssets.map((asset) => {
                            const name = asset.split('/').pop() || asset;
                            return <option key={asset} value={asset}>{name}</option>;
                          })}
                        </select>
                      </div>

                      {/* Character Metadata Fields */}
                      <div className="space-y-2 pt-1.5 border-t border-border/30">
                        <span className="text-[8px] font-bold text-muted-foreground uppercase tracking-wider block">Metadata</span>
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(char.customProperties || {}).map(([key, val]) => (
                            <div key={key} className="flex items-center gap-1 bg-input-bg border border-border px-2 py-0.5 rounded text-[10px] text-foreground max-w-full hover:border-muted-foreground/35 transition-colors">
                              <span className="font-mono text-primary font-semibold truncate max-w-[80px]" title={key}>{key}</span>
                              <span className="text-muted-foreground/60">:</span>
                              <span className="truncate max-w-[100px] font-medium" title={val}>{val}</span>
                              <button
                                onClick={() => {
                                  const nextProps = { ...char.customProperties };
                                  delete nextProps[key];
                                  store.updateCharacter(char.id, char.name, char.portraits, nextProps);
                                }}
                                className="text-muted-foreground hover:text-destructive cursor-pointer transition-colors p-0.5 ml-0.5"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>

                        {/* Add metadata field — controlled React state, no document.getElementById (BUG-06) */}
                        <div className="flex gap-1.5 pt-0.5">
                          <input 
                            type="text" 
                            placeholder="Key" 
                            value={newCharPropKey[char.id] ?? ''}
                            onChange={(e) => setNewCharPropKey(prev => ({ ...prev, [char.id]: e.target.value }))}
                            className="w-1/2 bg-input-bg border border-border rounded px-2 py-1 text-[10px]"
                          />
                          <input 
                            type="text" 
                            placeholder="Val" 
                            value={newCharPropVal[char.id] ?? ''}
                            onChange={(e) => setNewCharPropVal(prev => ({ ...prev, [char.id]: e.target.value }))}
                            className="w-1/2 bg-input-bg border border-border rounded px-2 py-1 text-[10px]"
                          />
                          <button
                            onClick={() => {
                              const key = (newCharPropKey[char.id] ?? '').trim();
                              const val = (newCharPropVal[char.id] ?? '').trim();
                              if (key && val) {
                                const nextProps = { ...char.customProperties, [key]: val };
                                store.updateCharacter(char.id, char.name, char.portraits, nextProps);
                                setNewCharPropKey(prev => ({ ...prev, [char.id]: '' }));
                                setNewCharPropVal(prev => ({ ...prev, [char.id]: '' }));
                              }
                            }}
                            className="p-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: ENVIRONMENTS */}
        {activeTab === 'environments' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Environments</span>
            </div>

            {/* Create Environment — Enter key submits (EDGE-19) */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Environment name..."
                value={newEnvName}
                onChange={(e) => setNewEnvName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addEnvironment()}
                className="flex-1 min-w-0 bg-input-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button 
                onClick={addEnvironment}
                className="p-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Environments List */}
            <div className="space-y-3">
              {Object.values(store.project.environments || {}).map((env) => (
                <div key={env.id} className="group p-3 bg-secondary/25 border border-border rounded-xl space-y-2 relative transition-all">
                  {editingEnvId === env.id ? (
                    /* Inline Environment Rename */
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-muted-foreground uppercase">Rename Environment</label>
                        <input
                          type="text"
                          value={editEnvName}
                          onChange={(e) => setEditEnvName(e.target.value)}
                          className="w-full bg-input-bg border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button 
                          onClick={() => setEditingEnvId(null)}
                          className="px-2.5 py-1 rounded bg-secondary text-[10px] text-foreground hover:opacity-95 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={() => handleSaveEnv(env.id)}
                          className="px-2.5 py-1 rounded bg-primary text-[10px] text-primary-foreground hover:opacity-95 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Environment Details */
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-foreground">{env.name}</span>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity shrink-0">
                          <button 
                            onClick={() => handleStartEditEnv(env.id, env.name)}
                            className="p-1 rounded text-muted-foreground hover:bg-secondary transition-colors"
                            title="Rename Environment"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={() => store.deleteEnvironment(env.id)}
                            className="text-destructive hover:bg-destructive/10 p-1 rounded transition-colors"
                            title="Delete Environment"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Description Editor — local state + onBlur prevents per-keystroke undo entries (EDGE-18) */}
                      <div className="space-y-0.5">
                        <label className="text-[8px] font-bold text-muted-foreground uppercase block">Description</label>
                        <textarea
                          rows={2}
                          value={localEnvDesc[env.id] ?? env.description}
                          onChange={(e) => setLocalEnvDesc(prev => ({ ...prev, [env.id]: e.target.value }))}
                          onBlur={() => store.updateEnvironment(env.id, env.name, localEnvDesc[env.id] ?? env.description, env.imagePath, env.customProperties)}
                          placeholder="e.g. Throne room of the emperor..."
                          className="w-full bg-input-bg border border-border rounded px-2 py-1 text-[10px] text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none leading-normal"
                        />
                      </div>

                      {/* Image / Concept Art Selector */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-bold text-muted-foreground uppercase flex items-center gap-1">
                          <ImageIcon className="w-3 h-3" /> Location Art
                        </label>
                        {env.imagePath ? (
                          <div className="relative group/img rounded-lg overflow-hidden border border-border/50 h-16 bg-muted">
                            <img 
                              src={getAssetUrl(env.imagePath)} 
                              alt={env.name} 
                              className="w-full h-full object-cover" 
                            />
                            <button
                              onClick={() => store.updateEnvironment(env.id, env.name, env.description, undefined, env.customProperties)}
                              className="absolute top-1 right-1 bg-destructive/90 text-destructive-foreground p-0.5 rounded opacity-0 group-hover/img:opacity-100 transition-opacity cursor-pointer"
                              title="Clear Image"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <select
                            value=""
                            onChange={(e) => {
                              if (!e.target.value) return;
                              store.updateEnvironment(env.id, env.name, env.description, e.target.value, env.customProperties);
                            }}
                            className="w-full bg-input-bg border border-border rounded px-2 py-1 text-[10px] text-muted-foreground"
                          >
                            <option value="">+ Bind Environment Art...</option>
                            {store.project.assets.map((asset) => {
                              const name = asset.split('/').pop() || asset;
                              return <option key={asset} value={asset}>{name}</option>;
                            })}
                          </select>
                        )}
                      </div>

                      {/* Custom Properties Manager */}
                      <div className="space-y-2 pt-1.5 border-t border-border/30">
                        <span className="text-[8px] font-bold text-muted-foreground uppercase tracking-wider block">Metadata</span>
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(env.customProperties || {}).map(([key, val]) => (
                            <div key={key} className="flex items-center gap-1 bg-input-bg border border-border px-2 py-0.5 rounded text-[10px] text-foreground max-w-full hover:border-muted-foreground/35 transition-colors">
                              <span className="font-mono text-primary font-semibold truncate max-w-[80px]" title={key}>{key}</span>
                              <span className="text-muted-foreground/60">:</span>
                              <span className="truncate max-w-[100px] font-medium" title={val}>{val}</span>
                              <button
                                onClick={() => {
                                  const nextProps = { ...env.customProperties };
                                  delete nextProps[key];
                                  store.updateEnvironment(env.id, env.name, env.description, env.imagePath, nextProps);
                                }}
                                className="text-muted-foreground hover:text-destructive cursor-pointer transition-colors p-0.5 ml-0.5"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>

                        {/* Add metadata field — controlled React state, no document.getElementById (BUG-06) */}
                        <div className="flex gap-1.5 pt-0.5">
                          <input 
                            type="text" 
                            placeholder="Key" 
                            value={newEnvPropKey[env.id] ?? ''}
                            onChange={(e) => setNewEnvPropKey(prev => ({ ...prev, [env.id]: e.target.value }))}
                            className="w-1/2 bg-input-bg border border-border rounded px-2 py-1 text-[10px]"
                          />
                          <input 
                            type="text" 
                            placeholder="Val" 
                            value={newEnvPropVal[env.id] ?? ''}
                            onChange={(e) => setNewEnvPropVal(prev => ({ ...prev, [env.id]: e.target.value }))}
                            className="w-1/2 bg-input-bg border border-border rounded px-2 py-1 text-[10px]"
                          />
                          <button
                            onClick={() => {
                              const key = (newEnvPropKey[env.id] ?? '').trim();
                              const val = (newEnvPropVal[env.id] ?? '').trim();
                              if (key && val) {
                                const nextProps = { ...env.customProperties, [key]: val };
                                store.updateEnvironment(env.id, env.name, env.description, env.imagePath, nextProps);
                                setNewEnvPropKey(prev => ({ ...prev, [env.id]: '' }));
                                setNewEnvPropVal(prev => ({ ...prev, [env.id]: '' }));
                              }
                            }}
                            className="p-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ))}
              {Object.keys(store.project.environments || {}).length === 0 && (
                <div className="text-center py-6 text-[10px] text-muted-foreground italic leading-relaxed">
                  No environments configured yet.<br />Add locations like "Throne Room" or "City Gates".
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: VARIABLE STATE MANAGER */}
        {activeTab === 'variables' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Global Variables</span>
            </div>

            {/* Create Variable */}
            <div className="space-y-2 bg-secondary/20 p-3 rounded-xl border border-border/50">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="var_name"
                  value={newVarName}
                  onChange={(e) => setNewVarName(e.target.value)}
                  className="flex-1 min-w-0 bg-input-bg border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <select
                  value={newVarType}
                  onChange={(e) => {
                    const type = e.target.value as VariableType;
                    setNewVarType(type);
                    setNewVarVal(type === 'bool' ? 'false' : type === 'int' ? '0' : '');
                  }}
                  className="bg-input-bg border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="bool">Bool</option>
                  <option value="int">Int</option>
                  <option value="str">Str</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Initial value..."
                  value={newVarVal}
                  onChange={(e) => setNewVarVal(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addVariable()}
                  className="flex-1 bg-input-bg border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button 
                  onClick={addVariable}
                  className="p-1.5 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center gap-1 text-xs px-3 font-semibold cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" /> Add
                </button>
              </div>
            </div>

            {/* Variables List */}
            <div className="space-y-1.5">
              {Object.values(store.project.variables).map((v) => (
                <div key={v.id} className="group p-2.5 bg-input-bg border border-border rounded-lg transition-all">
                  {editingVarId === v.id ? (
                    /* Inline Variable Editor */
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-muted-foreground uppercase">Var Name</label>
                          <input
                            type="text"
                            value={editVarName}
                            onChange={(e) => setEditVarName(e.target.value)}
                            className="w-full bg-input-bg border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-muted-foreground uppercase">Var Type</label>
                          <select
                            value={editVarType}
                            onChange={(e) => {
                              const type = e.target.value as VariableType;
                              setEditVarType(type);
                              setEditVarVal(type === 'bool' ? 'false' : type === 'int' ? '0' : '');
                            }}
                            className="w-full bg-input-bg border border-border rounded-lg px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            <option value="bool">Bool</option>
                            <option value="int">Int</option>
                            <option value="str">Str</option>
                          </select>
                        </div>
                      </div>
                      
                      <div className="space-y-1">
                        <label className="text-[9px] font-bold text-muted-foreground uppercase">Value</label>
                        <input
                          type="text"
                          value={editVarVal}
                          onChange={(e) => setEditVarVal(e.target.value)}
                          className="w-full bg-input-bg border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>

                      <div className="flex justify-end gap-1.5 pt-1">
                        <button 
                          onClick={() => setEditingVarId(null)}
                          className="px-2.5 py-1 rounded bg-secondary text-[10px] text-foreground hover:opacity-95 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={() => handleSaveVariable(v.id)}
                          className="px-2.5 py-1 rounded bg-primary text-[10px] text-primary-foreground hover:opacity-95 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Static Variable Display */
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex flex-col truncate">
                        <span className="font-semibold text-foreground font-mono truncate">{v.name}</span>
                        <span className="text-[10px] text-muted-foreground uppercase">{v.type} = {String(v.value)}</span>
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity shrink-0">
                        <button 
                          onClick={() => handleStartEditVar(v.id, v.name, v.type, v.value)}
                          className="p-1 rounded text-muted-foreground hover:bg-secondary transition-colors"
                          title="Edit Variable"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          onClick={() => store.deleteVariable(v.id)}
                          className="p-1 rounded text-destructive hover:bg-destructive/10 transition-colors"
                          title="Delete Variable"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 7: LOCAL ASSET LIBRARY */}
        {activeTab === 'assets' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Asset Library</span>
              <button 
                onClick={handleImportAsset}
                className="text-[10px] text-primary font-bold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" /> Import Local...
              </button>
            </div>

            {/* Asset Thumbnails Grid */}
            <div className="grid grid-cols-2 gap-2">
              {store.project.assets.map((asset) => {
                const name = asset.split('/').pop() || asset;
                return (
                  <div key={asset} className="border border-border bg-secondary/15 rounded-lg p-1.5 flex flex-col items-center gap-1.5 relative group overflow-hidden">
                    <img 
                      src={getAssetUrl(asset)} 
                      alt={name} 
                      className="w-full h-16 object-cover rounded bg-muted shrink-0" 
                    />
                    <span className="text-[9px] text-muted-foreground truncate w-full text-center px-1" title={name}>
                      {name}
                    </span>
                    
                    {/* Delete asset overlay */}
                    <button 
                      onClick={() => {
                        if (confirm(`Remove this asset from project? All associated character portraits, environments, and node preview references will be cleared.`)) {
                          store.deleteAsset(asset);
                        }
                      }}
                      className="absolute top-1 right-1 bg-destructive/90 text-destructive-foreground p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              {store.project.assets.length === 0 && (
                <div className="col-span-2 text-center py-8 text-xs text-muted-foreground">
                  No assets imported yet.<br />
                  <span className="opacity-75 text-[10px]">Use the import button to copy local images.</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
