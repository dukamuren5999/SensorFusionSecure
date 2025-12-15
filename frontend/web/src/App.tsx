import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface SensorData {
  id: string;
  name: string;
  encryptedValue: number;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [sensors, setSensors] = useState<SensorData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingData, setCreatingData] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newSensorData, setNewSensorData] = useState({ name: "", value: "", description: "" });
  const [selectedSensor, setSelectedSensor] = useState<SensorData | null>(null);
  const [decryptedValue, setDecryptedValue] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [operationHistory, setOperationHistory] = useState<string[]>([]);
  const [stats, setStats] = useState({ total: 0, verified: 0, avgValue: 0 });
  const [chartData, setChartData] = useState<number[]>([]);
  const [activeTab, setActiveTab] = useState<'sensors' | 'history' | 'stats'>('sensors');
  const [searchTerm, setSearchTerm] = useState("");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
        addHistory("FHEVM initialized");
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setSensors([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const sensorsList: SensorData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          sensorsList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: 0,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setSensors(sensorsList);
      updateStats(sensorsList);
      updateChartData(sensorsList);
      addHistory(`Loaded ${sensorsList.length} sensor records`);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data from blockchain" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setSensors([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (data: SensorData[]) => {
    const total = data.length;
    const verified = data.filter(d => d.isVerified).length;
    const avgValue = data.length > 0 ? data.reduce((sum, d) => sum + d.publicValue1, 0) / data.length : 0;
    setStats({ total, verified, avgValue });
  };

  const updateChartData = (data: SensorData[]) => {
    const values = data.map(d => d.publicValue1).slice(0, 10);
    setChartData(values);
  };

  const addHistory = (action: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setOperationHistory(prev => [`[${timestamp}] ${action}`, ...prev.slice(0, 9)]);
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM initialization" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createSensorData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingData(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating sensor data with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      
      const sensorValue = parseInt(newSensorData.value) || 0;
      const businessId = `sensor-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, sensorValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newSensorData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        sensorValue + 10,
        sensorValue + 20,
        newSensorData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Sensor data created!" });
      
      setShowCreateModal(false);
      setNewSensorData({ name: "", value: "", description: "" });
      
      setTimeout(async () => {
        await loadData();
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 1000);
      
      addHistory(`Created sensor: ${newSensorData.name}`);
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingData(false); 
    }
  };

  const handleDecryptClick = async (sensorId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(sensorId);
  };

  const decryptData = async (sensorId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(sensorId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        addHistory(`Decrypted verified data: ${storedValue}`);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(sensorId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(sensorId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      addHistory(`Decrypted sensor data: ${clearValue}`);
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        addHistory("Checked contract availability: Success");
      }
    } catch (e) {
      console.error("Availability check failed:", e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Availability check failed" 
      });
    } finally {
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    }
  };

  const filteredSensors = sensors.filter(sensor => 
    sensor.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    sensor.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    sensor.creator.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading sensor fusion system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>SensorFusionSecure</h1>
          <p>FHE Encrypted Sensor Analysis</p>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={handleCheckAvailability} 
            className="availability-btn"
          >
            Check Availability
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
            title={!isConnected ? "Connect wallet" : !isInitialized ? "FHEVM initializing" : ""}
          >
            + New Sensor Data
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      {!isConnected && (
        <div className="connection-banner">
          <div className="banner-content">
            <span className="banner-icon">🔐</span>
            <div className="banner-text">
              <strong>Connect Wallet</strong> to initialize FHE SDK
            </div>
            <button 
              className="banner-close" 
              onClick={() => setShowConnectPrompt(false)}
            >
              ×
            </button>
          </div>
        </div>
      )}
      
      {showConnectPrompt && (
        <div className="modal-overlay">
          <div className="connect-prompt-modal">
            <div className="modal-header">
              <h2>Connect Wallet Required</h2>
              <button onClick={() => setShowConnectPrompt(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="connect-icon">🔐</div>
              <h3>Wallet Connection Required</h3>
              <p>Connect wallet to enable FHE operations:</p>
              
              <div className="connect-steps">
                <div className="step">
                  <div className="step-number">1</div>
                  <div className="step-content">
                    <h4>Connect Wallet</h4>
                    <p>Use button in top right</p>
                  </div>
                </div>
                
                <div className="step">
                  <div className="step-number">2</div>
                  <div className="step-content">
                    <h4>Initialize FHE SDK</h4>
                    <p>FHEVM auto-initializes</p>
                  </div>
                </div>
                
                <div className="step">
                  <div className="step-number">3</div>
                  <div className="step-content">
                    <h4>Start Interacting</h4>
                    <p>Create or decrypt data</p>
                  </div>
                </div>
              </div>
              
              <div className="wallet-connect-center">
                <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowConnectPrompt(false)} className="cancel-btn">Cancel</button>
            </div>
          </div>
        </div>
      )}
      
      <div className="main-content">
        <div className="stats-section">
          <div className="stat-card">
            <h3>Total Sensors</h3>
            <div className="stat-value">{stats.total}</div>
            <div className="stat-trend">FHE Protected</div>
          </div>
          
          <div className="stat-card">
            <h3>Verified Data</h3>
            <div className="stat-value">{stats.verified}/{stats.total}</div>
            <div className="stat-trend">On-chain Verified</div>
          </div>
          
          <div className="stat-card">
            <h3>Avg Value</h3>
            <div className="stat-value">{stats.avgValue.toFixed(1)}</div>
            <div className="stat-trend">FHE Encrypted</div>
          </div>
        </div>
        
        <div className="tabs-section">
          <div className="tabs-header">
            <button 
              className={`tab-btn ${activeTab === 'sensors' ? 'active' : ''}`}
              onClick={() => setActiveTab('sensors')}
            >
              Sensor Data
            </button>
            <button 
              className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              Operation History
            </button>
            <button 
              className={`tab-btn ${activeTab === 'stats' ? 'active' : ''}`}
              onClick={() => setActiveTab('stats')}
            >
              Statistics
            </button>
          </div>
          
          <div className="tabs-content">
            {activeTab === 'sensors' && (
              <div className="data-section">
                <div className="section-header">
                  <h2>Sensor Data List</h2>
                  <div className="header-actions">
                    <div className="search-box">
                      <input
                        type="text"
                        placeholder="Search sensors..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="search-input"
                      />
                    </div>
                    <button 
                      onClick={loadData} 
                      className="refresh-btn" 
                      disabled={isRefreshing}
                    >
                      {isRefreshing ? "Refreshing..." : "Refresh"}
                    </button>
                  </div>
                </div>
                
                {!isConnected && (
                  <div className="view-only-notice">
                    <div className="notice-icon">👀</div>
                    <div className="notice-content">
                      <h4>View Only Mode</h4>
                      <p>Connect wallet to enable:</p>
                      <ul>
                        <li>• Create sensor data with FHE</li>
                        <li>• Decrypt and verify data</li>
                        <li>• Full interaction</li>
                      </ul>
                    </div>
                  </div>
                )}
                
                <div className="data-list">
                  {filteredSensors.length === 0 ? (
                    <div className="no-data">
                      <p>No sensor data found</p>
                      <button 
                        className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                        onClick={handleCreateClick}
                        title={!isConnected ? "Connect wallet" : !isInitialized ? "FHEVM initializing" : ""}
                      >
                        {!isConnected ? "Connect to Create" : "Create First Data"}
                      </button>
                    </div>
                  ) : filteredSensors.map((sensor, index) => (
                    <div 
                      className={`data-item ${selectedSensor?.id === sensor.id ? "selected" : ""} ${sensor.isVerified ? "verified" : ""}`} 
                      key={index}
                      onClick={() => {
                        setSelectedSensor(sensor);
                        setDecryptedValue(sensor.decryptedValue || null);
                      }}
                    >
                      <div className="data-title">{sensor.name}</div>
                      <div className="data-meta">
                        <span>Value: {sensor.publicValue1}</span>
                        <span>Created: {new Date(sensor.timestamp * 1000).toLocaleDateString()}</span>
                      </div>
                      <div className="data-status">
                        Status: {sensor.isVerified ? "✅ Verified" : "🔓 Unverified"}
                        {sensor.isVerified && sensor.decryptedValue && (
                          <span className="verified-value">Decrypted: {sensor.decryptedValue}</span>
                        )}
                      </div>
                      <div className="data-creator">Creator: {sensor.creator.substring(0, 6)}...{sensor.creator.substring(38)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {activeTab === 'history' && (
              <div className="history-section">
                <div className="section-header">
                  <h2>Operation History</h2>
                  <button 
                    onClick={() => setOperationHistory([])} 
                    className="clear-history-btn"
                  >
                    Clear History
                  </button>
                </div>
                <div className="history-list">
                  {operationHistory.length === 0 ? (
                    <div className="empty-history">
                      <p>No operations yet</p>
                      <p className="subtext">Your operations will appear here</p>
                    </div>
                  ) : (
                    operationHistory.map((entry, index) => (
                      <div key={index} className="history-entry">{entry}</div>
                    ))
                  )}
                </div>
              </div>
            )}
            
            {activeTab === 'stats' && (
              <div className="chart-section">
                <div className="chart-card">
                  <h3>Sensor Values Chart</h3>
                  <div className="chart-container">
                    {chartData.length === 0 ? (
                      <div className="empty-chart">
                        <p>No data to display</p>
                        <p className="subtext">Create some sensor data first</p>
                      </div>
                    ) : (
                      chartData.map((value, index) => (
                        <div key={index} className="chart-bar" style={{ height: `${Math.min(value * 10, 200)}px` }}>
                          <span className="bar-value">{value}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                
                <div className="info-card">
                  <h3>System Information</h3>
                  <div className="info-list">
                    <div className="info-item">
                      <span>Total Sensors:</span>
                      <span>{stats.total}</span>
                    </div>
                    <div className="info-item">
                      <span>Verified Data:</span>
                      <span>{stats.verified}</span>
                    </div>
                    <div className="info-item">
                      <span>Average Value:</span>
                      <span>{stats.avgValue.toFixed(2)}</span>
                    </div>
                    <div className="info-item">
                      <span>Wallet Connected:</span>
                      <span>{isConnected ? "Yes" : "No"}</span>
                    </div>
                    <div className="info-item">
                      <span>FHEVM Status:</span>
                      <span>{isInitialized ? "Initialized" : "Not Initialized"}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateSensor 
          onSubmit={createSensorData} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingData} 
          sensorData={newSensorData} 
          setSensorData={setNewSensorData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedSensor && (
        <SensorDetailModal 
          sensor={selectedSensor} 
          onClose={() => { 
            setSelectedSensor(null); 
            setDecryptedValue(null); 
          }} 
          decryptedValue={decryptedValue} 
          setDecryptedValue={setDecryptedValue} 
          isDecrypting={isDecrypting || fheIsDecrypting} 
          decryptData={() => handleDecryptClick(selectedSensor.id)}
          isConnected={isConnected}
          isFhevmInitialized={isInitialized && !fhevmInitializing}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
            <button 
              className="close-transaction-btn" 
              onClick={() => setTransactionStatus({ visible: false, status: "pending", message: "" })}
            >
              ×
            </button>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <p>SensorFusionSecure - Fully Homomorphic Encryption for Sensor Data</p>
          <p>Data encrypted with Zama FHE 🔐 | All operations on-chain verified</p>
        </div>
      </footer>
    </div>
  );
};

const ModalCreateSensor: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  sensorData: any;
  setSensorData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, sensorData, setSensorData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'value') {
      const intValue = value.replace(/[^\d]/g, '');
      setSensorData({ ...sensorData, [name]: intValue });
    } else {
      setSensorData({ ...sensorData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-sensor-modal">
        <div className="modal-header">
          <h2>New Sensor Data</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 Encryption</strong>
            <p>Sensor value encrypted with Zama FHE (Integer only)</p>
          </div>
          
          <div className="form-group">
            <label>Sensor Name *</label>
            <input 
              type="text" 
              name="name" 
              value={sensorData.name} 
              onChange={handleChange} 
              placeholder="Enter sensor name..." 
            />
          </div>
          
          <div className="form-group">
            <label>Sensor Value (Integer) *</label>
            <input 
              type="number" 
              name="value" 
              value={sensorData.value} 
              onChange={handleChange} 
              placeholder="Enter sensor value..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted Integer</div>
          </div>
          
          <div className="form-group">
            <label>Description</label>
            <textarea 
              name="description" 
              value={sensorData.description} 
              onChange={handleChange} 
              placeholder="Enter description..." 
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !sensorData.name || !sensorData.value} 
            className="submit-btn"
          >
            {creating || isEncrypting ? "Encrypting..." : "Create Data"}
          </button>
        </div>
      </div>
    </div>
  );
};

const SensorDetailModal: React.FC<{
  sensor: SensorData;
  onClose: () => void;
  decryptedValue: number | null;
  setDecryptedValue: (value: number | null) => void;
  isDecrypting: boolean;
  decryptData: () => Promise<number | null>;
  isConnected: boolean;
  isFhevmInitialized: boolean;
}> = ({ sensor, onClose, decryptedValue, setDecryptedValue, isDecrypting, decryptData, isConnected, isFhevmInitialized }) => {
  const handleDecrypt = async () => {
    if (!isConnected) return;
    if (!isFhevmInitialized) return;
    
    if (decryptedValue !== null) { 
      setDecryptedValue(null); 
      return; 
    }
    
    const decrypted = await decryptData();
    if (decrypted !== null) {
      setDecryptedValue(decrypted);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="sensor-detail-modal">
        <div className="modal-header">
          <h2>Sensor Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="sensor-info">
            <div className="info-item">
              <span>Sensor Name:</span>
              <strong>{sensor.name}</strong>
            </div>
            <div className="info-item">
              <span>Creator:</span>
              <strong>{sensor.creator.substring(0, 6)}...{sensor.creator.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Date Created:</span>
              <strong>{new Date(sensor.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
            <div className="info-item">
              <span>Public Value 1:</span>
              <strong>{sensor.publicValue1}</strong>
            </div>
            <div className="info-item">
              <span>Public Value 2:</span>
              <strong>{sensor.publicValue2}</strong>
            </div>
            <div className="info-item">
              <span>Description:</span>
              <strong>{sensor.description}</strong>
            </div>
          </div>
          
          <div className="data-section">
            <h3>Encrypted Sensor Data</h3>
            
            <div className="data-row">
              <div className="data-label">Encrypted Value:</div>
              <div className="data-value">
                {sensor.isVerified && sensor.decryptedValue ? 
                  `${sensor.decryptedValue} (Verified)` : 
                  decryptedValue !== null ? 
                  `${decryptedValue} (Decrypted)` : 
                  "🔒 FHE Encrypted"
                }
              </div>
              {!isConnected ? (
                <button 
                  className="decrypt-btn disabled"
                  title="Connect wallet to decrypt"
                >
                  🔐 Connect to Decrypt
                </button>
              ) : !isFhevmInitialized ? (
                <button 
                  className="decrypt-btn disabled"
                  title="FHEVM initializing"
                >
                  ⏳ Initializing...
                </button>
              ) : (
                <button 
                  className={`decrypt-btn ${(sensor.isVerified || decryptedValue !== null) ? 'decrypted' : ''}`}
                  onClick={handleDecrypt} 
                  disabled={isDecrypting}
                >
                  {isDecrypting ? (
                    "🔓 Verifying..."
                  ) : sensor.isVerified ? (
                    "✅ Verified"
                  ) : decryptedValue !== null ? (
                    "🔄 Re-verify"
                  ) : (
                    "🔓 Verify Decryption"
                  )}
                </button>
              )}
            </div>
            
            <div className="fhe-info">
              <div className="fhe-icon">🔐</div>
              <div>
                <strong>FHE Encryption Process</strong>
                <p>Data encrypted on-chain. Click to perform offline decryption and on-chain verification.</p>
                {!isConnected && (
                  <p className="fhe-warning">⚠️ Wallet required for decryption</p>
                )}
                {isConnected && !isFhevmInitialized && (
                  <p className="fhe-warning">⚠️ FHEVM initializing</p>
                )}
              </div>
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
          {!sensor.isVerified && isConnected && isFhevmInitialized && (
            <button 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
              className="verify-btn"
            >
              {isDecrypting ? "Verifying..." : "Verify on-chain"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;