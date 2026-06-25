import React, { useState } from 'react';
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
  Edit2
} from 'lucide-react';
import { importAsset } from '../utils/fileSystem.ts';
import { getAssetUrl } from '../utils/assetHelper.ts';

type TabType = 'active-node' | 'scenes' | 'characters' | 'variables' | 'assets';

export default function InspectorPanel() {
  const store = useProjectStore();
  const [activeTab, setActiveTab] = useState<TabType>('active-node');
  
  // Local states for creations
  const [newCharName, setNewCharName] = useState('');
  const [newVarName, setNewVarName] = useState('');
  const [newVarType, setNewVarType] = useState<VariableType>('bool');
  const [newVarVal, setNewVarVal] = useState('false');
  const [newSceneName, setNewSceneName] = useState('');
  const [newSceneColor, setNewSceneColor] = useState('#8b5cf6');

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

  const selectedNode = store.selectedNodeId ? store.project.nodes[store.selectedNodeId] : null;

  // Auto-switch to active node tab when a node is selected
  React.useEffect(() => {
    if (selectedNode) {
      setActiveTab('active-node');
    }
  }, [store.selectedNodeId]);

  const handleImportAsset = async () => {
    await importAsset();
  };

  const addCharacter = () => {
    if (!newCharName.trim()) return;
    const success = store.addCharacter(newCharName.trim());
    if (success) {
      setNewCharName('');
    } else {
      alert("A character with this name already exists!");
    }
  };

  const handleStartEditChar = (id: string, name: string) => {
    setEditingCharId(id);
    setEditCharName(name);
  };

  const handleSaveChar = (id: string, portraits: string[]) => {
    if (!editCharName.trim()) return;
    const success = store.updateCharacter(id, editCharName.trim(), portraits);
    if (success) {
      setEditingCharId(null);
    } else {
      alert("A character with this name already exists!");
    }
  };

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
      alert("A variable with this name already exists!");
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
      alert("A variable with this name already exists!");
    }
  };

  const addScene = () => {
    if (!newSceneName.trim()) return;
    const success = store.addScene(newSceneName.trim(), newSceneColor);
    if (success) {
      setNewSceneName('');
    } else {
      alert("A scene with this name already exists!");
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
      alert("A scene with this name already exists!");
    }
  };

  // Safe variables reference lookup for active node
  const activeNodeVar = (selectedNode && selectedNode.data.variableId) 
    ? store.project.variables[selectedNode.data.variableId] 
    : null;

  return (
    <div className="w-80 border-l border-border bg-card text-card-foreground flex flex-col h-full select-none shadow-[-4px_0_20px_rgba(0,0,0,0.03)] dark:shadow-none">
      {/* Tabs Headers */}
      <div className="flex border-b border-border bg-muted/65">
        {(
          [
            { id: 'active-node', icon: Settings, label: 'Properties' },
            { id: 'scenes', icon: Layers, label: 'Scenes' },
            { id: 'characters', icon: Users, label: 'Cast' },
            { id: 'variables', icon: Database, label: 'State' },
            { id: 'assets', icon: FileImage, label: 'Assets' }
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            title={tab.label}
            className={`flex-1 py-3 flex items-center justify-center border-b-2 text-xs transition-all duration-150 cursor-pointer ${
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

                {/* Node Title */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Node Title</label>
                  <input
                    type="text"
                    value={selectedNode.data.title}
                    onChange={(e) => store.updateNodeData(selectedNode.id, { title: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                {/* --- Dialogue/Monologue text --- */}
                {(selectedNode.type === 'dialogue' || selectedNode.type === 'monologue') && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Dialogue Text</label>
                    <textarea
                      rows={4}
                      value={selectedNode.data.text || ''}
                      onChange={(e) => store.updateNodeData(selectedNode.id, { text: e.target.value })}
                      placeholder="Write dialogue line here..."
                      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none leading-relaxed"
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
                        className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                          className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                        className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                          <label className="text-[10px] font-bold text-muted-foreground uppercase">Operator</label>
                          <select
                            value={selectedNode.data.conditionOperator || '=='}
                            onChange={(e) => store.updateNodeData(selectedNode.id, { conditionOperator: e.target.value as any })}
                            className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                              className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                              className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                          ) : (
                            <input
                              type="text"
                              value={String(selectedNode.data.conditionValue ?? '')}
                              onChange={(e) => {
                                store.updateNodeData(selectedNode.id, { conditionValue: e.target.value });
                              }}
                              className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                        className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                            className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                                className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                                className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                              />
                            ) : (
                              <input
                                type="text"
                                value={String(selectedNode.data.setValue ?? '')}
                                onChange={(e) => {
                                  store.updateNodeData(selectedNode.id, { setValue: e.target.value });
                                }}
                                className="w-full bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                      className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">Select Scene...</option>
                      {Object.values(store.project.scenes).map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* --- Storyboard / Node Attachment --- */}
                {selectedNode.type !== 'jump' && selectedNode.type !== 'hub' && (
                  <div className="space-y-1 pt-2 border-t border-border/50">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase flex items-center gap-1">
                      <ImageIcon className="w-3.5 h-3.5" /> Storyboard Image
                    </label>
                    <select
                      value={selectedNode.data.imageAttachment || ''}
                      onChange={(e) => store.updateNodeData(selectedNode.id, { imageAttachment: e.target.value || undefined })}
                      className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">Attach Image...</option>
                      {store.project.assets.map((asset) => {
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
                        : 'bg-background border-border text-foreground hover:bg-secondary'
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
              /* If no node is selected, show general project settings */
              <div className="space-y-4">
                <div className="border-b border-border pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Project Properties</span>
                </div>
                
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Project Title</label>
                  <input
                    type="text"
                    value={store.project.title}
                    onChange={(e) => store.updateProjectMeta(e.target.value, store.project.description)}
                    className="w-full bg-background border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase">Description</label>
                  <textarea
                    rows={4}
                    value={store.project.description}
                    onChange={(e) => store.updateProjectMeta(store.project.title, e.target.value)}
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none leading-relaxed"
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
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SCENE NAVIGATOR */}
        {activeTab === 'scenes' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Story Scenes</span>
            </div>

            {/* Create Scene */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="New scene..."
                value={newSceneName}
                onChange={(e) => setNewSceneName(e.target.value)}
                className="flex-1 min-w-0 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                <div key={s.id} className="group flex flex-col p-1.5 bg-background border border-border rounded-lg transition-all">
                  {editingSceneId === s.id ? (
                    /* Inline Scene Editor */
                    <div className="space-y-2 p-1">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={editSceneName}
                          onChange={(e) => setEditSceneName(e.target.value)}
                          className="flex-1 min-w-0 bg-background border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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

        {/* TAB 3: CAST / CHARACTERS */}
        {activeTab === 'characters' && (
          <div className="space-y-4">
            <div className="border-b border-border pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Character Cast</span>
            </div>

            {/* Create Character */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Character name..."
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
                className="flex-1 min-w-0 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                          className="w-full bg-background border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                          onClick={() => handleSaveChar(char.id, char.portraits)}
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
                              <div key={p} className="flex items-center gap-1 bg-background border border-border pl-2 pr-1 py-0.5 rounded text-[10px] text-foreground max-w-full">
                                <span className="truncate">{name}</span>
                                <button 
                                  onClick={() => store.updateCharacter(
                                    char.id, 
                                    char.name, 
                                    char.portraits.filter(pPath => pPath !== p)
                                  )}
                                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                        
                        {/* Add Portrait to character */}
                        <select
                          value=""
                          onChange={(e) => {
                            if (!e.target.value) return;
                            if (!char.portraits.includes(e.target.value)) {
                              store.updateCharacter(char.id, char.name, [...char.portraits, e.target.value]);
                            }
                          }}
                          className="w-full bg-background border border-border rounded-lg px-2 py-1 text-[10px] text-muted-foreground mt-1"
                        >
                          <option value="">+ Bind Portrait Asset...</option>
                          {store.project.assets.map((asset) => {
                            const name = asset.split('/').pop() || asset;
                            return <option key={asset} value={asset}>{name}</option>;
                          })}
                        </select>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: VARIABLE STATE MANAGER */}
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
                  className="flex-1 min-w-0 bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <select
                  value={newVarType}
                  onChange={(e) => {
                    const type = e.target.value as VariableType;
                    setNewVarType(type);
                    setNewVarVal(type === 'bool' ? 'false' : type === 'int' ? '0' : '');
                  }}
                  className="bg-background border border-border rounded-lg px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                  className="flex-1 bg-background border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                <div key={v.id} className="group p-2.5 bg-background border border-border rounded-lg transition-all">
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
                            className="w-full bg-background border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                            className="w-full bg-background border border-border rounded-lg px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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
                          className="w-full bg-background border border-border rounded-lg px-2.5 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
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

        {/* TAB 5: LOCAL ASSET LIBRARY */}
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
                        if (confirm(`Remove this asset from project? All associated character portraits and node preview references will be cleared.`)) {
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
