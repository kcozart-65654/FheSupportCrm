import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface SupportTicket {
  id: number;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  timestamp: number;
  creator: string;
  isVerified?: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newTicketData, setNewTicketData] = useState({ name: "", value: "", description: "" });
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [stats, setStats] = useState({ total: 0, verified: 0, avgValue: 0 });
  const [history, setHistory] = useState<Array<{ action: string; timestamp: number; details: string }>>([]);
  const [showFaq, setShowFaq] = useState(false);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('FHEVM init failed:', error);
        setTransactionStatus({ visible: true, status: "error", message: "FHEVM initialization failed" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadData = async () => {
      try {
        const contract = await getContractReadOnly();
        if (contract) {
          setContractAddress(await contract.getAddress());
          await loadTickets(contract);
        }
      } catch (error) {
        console.error('Load error:', error);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [isConnected]);

  const loadTickets = async (contract: any) => {
    setIsRefreshing(true);
    try {
      const businessIds = await contract.getAllBusinessIds();
      const ticketsList: SupportTicket[] = [];
      
      for (const businessId of businessIds) {
        try {
          const data = await contract.getBusinessData(businessId);
          ticketsList.push({
            id: parseInt(businessId.replace('ticket-', '')) || Date.now(),
            name: data.name,
            encryptedValue: businessId,
            publicValue1: Number(data.publicValue1) || 0,
            publicValue2: Number(data.publicValue2) || 0,
            description: data.description,
            timestamp: Number(data.timestamp),
            creator: data.creator,
            isVerified: data.isVerified,
            decryptedValue: Number(data.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading ticket:', e);
        }
      }
      
      setTickets(ticketsList);
      updateStats(ticketsList);
      addHistory("Data refreshed", ticketsList.length);
    } catch (e) {
      console.error('Failed to load tickets:', e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (ticketsList: SupportTicket[]) => {
    const total = ticketsList.length;
    const verified = ticketsList.filter(t => t.isVerified).length;
    const avgValue = total > 0 ? ticketsList.reduce((sum, t) => sum + t.publicValue1, 0) / total : 0;
    setStats({ total, verified, avgValue });
  };

  const addHistory = (action: string, details: any) => {
    setHistory(prev => [{
      action,
      timestamp: Date.now(),
      details: typeof details === 'string' ? details : JSON.stringify(details)
    }, ...prev.slice(0, 9)]);
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet to create tickets" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM initializing..." });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createTicket = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingTicket(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating ticket with FHE encryption..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      
      const satisfactionValue = parseInt(newTicketData.value) || 0;
      const businessId = `ticket-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, satisfactionValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newTicketData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Math.floor(Math.random() * 10) + 1,
        0,
        newTicketData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Ticket created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      const contractRead = await getContractReadOnly();
      if (contractRead) await loadTickets(contractRead);
      addHistory("Ticket created", newTicketData.name);
      setShowCreateModal(false);
      setNewTicketData({ name: "", value: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingTicket(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet to decrypt" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ visible: true, status: "error", message: "FHEVM not initialized" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ visible: true, status: "success", message: "Data already verified" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addHistory("Data verified", businessId);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      const contract = await getContractReadOnly();
      if (contract) await loadTickets(contract);
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted and verified!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      addHistory("Data decrypted", businessId);
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ visible: true, status: "success", message: "Data already verified" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        const contract = await getContractReadOnly();
        if (contract) await loadTickets(contract);
        return null;
      }
      
      setTransactionStatus({ visible: true, status: "error", message: "Decryption failed: " + (e.message || "Unknown error") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addHistory("Contract check", "Available");
      }
    } catch (e) {
      console.error('Availability check failed:', e);
    }
  };

  const filteredTickets = tickets.filter(ticket => 
    ticket.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    ticket.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing FHE Support CRM...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>FheSupportCRM</h1>
        </div>
        
        <div className="header-actions">
          <div className="search-container">
            <input
              type="text"
              placeholder="Search tickets..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="search-input"
            />
          </div>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
          >
            + New Ticket
          </button>
          <button 
            onClick={handleCheckAvailability}
            className="check-btn"
          >
            Check Status
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content-container">
        <div className="left-panel">
          <div className="dashboard-section">
            <h2>Support Dashboard</h2>
            <div className="dashboard-panels">
              <div className="panel">
                <h3>Total Tickets</h3>
                <div className="stat-value">{stats.total}</div>
              </div>
              <div className="panel">
                <h3>Verified</h3>
                <div className="stat-value">{stats.verified}</div>
              </div>
              <div className="panel">
                <h3>Avg Sentiment</h3>
                <div className="stat-value">{stats.avgValue.toFixed(1)}</div>
              </div>
            </div>
          </div>
          
          <div className="tickets-section">
            <div className="section-header">
              <h2>Support Tickets</h2>
              <div className="header-actions">
                <button 
                  onClick={() => {
                    const contract = getContractReadOnly();
                    if (contract) loadTickets(contract);
                  }} 
                  className="refresh-btn" 
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </div>
            
            <div className="tickets-list">
              {filteredTickets.length === 0 ? (
                <div className="no-tickets">
                  <p>No support tickets found</p>
                  <button 
                    className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                    onClick={handleCreateClick}
                  >
                    {!isConnected ? "Connect Wallet" : "Create First Ticket"}
                  </button>
                </div>
              ) : filteredTickets.map((ticket, index) => (
                <div 
                  className={`ticket-item ${selectedTicket?.id === ticket.id ? "selected" : ""} ${ticket.isVerified ? "verified" : ""}`} 
                  key={index}
                  onClick={() => setSelectedTicket(ticket)}
                >
                  <div className="ticket-title">{ticket.name}</div>
                  <div className="ticket-meta">
                    <span>Sentiment: {ticket.publicValue1}/10</span>
                    <span>{new Date(ticket.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                  <div className="ticket-status">
                    {ticket.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        
        <div className="right-panel">
          {selectedTicket ? (
            <div className="ticket-detail">
              <div className="detail-header">
                <h2>Ticket Details</h2>
                <button className="close-detail" onClick={() => setSelectedTicket(null)}>×</button>
              </div>
              
              <div className="detail-content">
                <div className="detail-item">
                  <span>Customer:</span>
                  <strong>{selectedTicket.name}</strong>
                </div>
                <div className="detail-item">
                  <span>Created:</span>
                  <strong>{new Date(selectedTicket.timestamp * 1000).toLocaleString()}</strong>
                </div>
                <div className="detail-item">
                  <span>Creator:</span>
                  <strong>{selectedTicket.creator.substring(0, 6)}...{selectedTicket.creator.substring(38)}</strong>
                </div>
                <div className="detail-item">
                  <span>Public Score:</span>
                  <strong>{selectedTicket.publicValue1}/10</strong>
                </div>
                
                <div className="data-section">
                  <h3>Encrypted Sentiment</h3>
                  <div className="data-row">
                    <div className="data-label">Customer Sentiment:</div>
                    <div className="data-value">
                      {selectedTicket.isVerified && selectedTicket.decryptedValue ? 
                        `${selectedTicket.decryptedValue} (Verified)` : 
                        "🔒 FHE Encrypted"
                      }
                    </div>
                    {!isConnected ? (
                      <button className="decrypt-btn disabled">Connect to Decrypt</button>
                    ) : !isInitialized ? (
                      <button className="decrypt-btn disabled">Initializing...</button>
                    ) : (
                      <button 
                        className={`decrypt-btn ${selectedTicket.isVerified ? 'decrypted' : ''}`}
                        onClick={() => handleDecryptClick(selectedTicket.encryptedValue)}
                      >
                        {selectedTicket.isVerified ? "✅ Verified" : "🔓 Decrypt"}
                      </button>
                    )}
                  </div>
                </div>
                
                <div className="description-section">
                  <h3>Issue Description</h3>
                  <p>{selectedTicket.description}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-detail">
              <div className="fhe-flow">
                <h3>FHE Encryption Flow</h3>
                <div className="flow-step">
                  <div className="step-icon">1</div>
                  <div className="step-content">
                    <h4>Customer Input</h4>
                    <p>Customer sentiment is encrypted client-side</p>
                  </div>
                </div>
                <div className="flow-arrow">↓</div>
                <div className="flow-step">
                  <div className="step-icon">2</div>
                  <div className="step-content">
                    <h4>On-chain Storage</h4>
                    <p>Encrypted data stored privately on-chain</p>
                  </div>
                </div>
                <div className="flow-arrow">↓</div>
                <div className="flow-step">
                  <div className="step-icon">3</div>
                  <div className="step-content">
                    <h4>Offline Processing</h4>
                    <p>FHE computation on encrypted data</p>
                  </div>
                </div>
                <div className="flow-arrow">↓</div>
                <div className="flow-step">
                  <div className="step-icon">4</div>
                  <div className="step-content">
                    <h4>Secure Decryption</h4>
                    <p>Authorized decryption with ZK proofs</p>
                  </div>
                </div>
              </div>
              
              <div className="history-section">
                <h3>Recent Activity</h3>
                <div className="history-list">
                  {history.length === 0 ? (
                    <p className="no-activity">No recent activity</p>
                  ) : (
                    history.map((item, index) => (
                      <div className="history-item" key={index}>
                        <div className="history-action">{item.action}</div>
                        <div className="history-time">{new Date(item.timestamp).toLocaleTimeString()}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              
              <button className="faq-toggle" onClick={() => setShowFaq(!showFaq)}>
                {showFaq ? "Hide FAQ" : "Show FAQ"}
              </button>
              
              {showFaq && (
                <div className="faq-section">
                  <h3>FHE CRM FAQ</h3>
                  <div className="faq-item">
                    <strong>What is FHE?</strong>
                    <p>Fully Homomorphic Encryption allows computation on encrypted data without decryption.</p>
                  </div>
                  <div className="faq-item">
                    <strong>How is data secured?</strong>
                    <p>All customer sentiment data is encrypted with Zama FHE and stored on-chain.</p>
                  </div>
                  <div className="faq-item">
                    <strong>Who can decrypt?</strong>
                    <p>Only authorized parties with proper credentials can decrypt customer data.</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>New Support Ticket</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE 🔐 Encryption</strong>
                <p>Customer sentiment will be encrypted with Zama FHE (Integer only)</p>
              </div>
              
              <div className="form-group">
                <label>Customer Name *</label>
                <input 
                  type="text" 
                  value={newTicketData.name} 
                  onChange={(e) => setNewTicketData({...newTicketData, name: e.target.value})} 
                  placeholder="Enter customer name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Sentiment Score (1-10) *</label>
                <input 
                  type="number" 
                  min="1" 
                  max="10" 
                  value={newTicketData.value} 
                  onChange={(e) => setNewTicketData({...newTicketData, value: e.target.value})} 
                  placeholder="Enter sentiment score..." 
                />
                <div className="data-type-label">FHE Encrypted Integer</div>
              </div>
              
              <div className="form-group">
                <label>Issue Description *</label>
                <textarea 
                  value={newTicketData.description} 
                  onChange={(e) => setNewTicketData({...newTicketData, description: e.target.value})} 
                  placeholder="Describe the issue..." 
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createTicket} 
                disabled={creatingTicket || isEncrypting || !newTicketData.name || !newTicketData.value} 
                className="submit-btn"
              >
                {creatingTicket || isEncrypting ? "Encrypting..." : "Create Ticket"}
              </button>
            </div>
          </div>
        </div>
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
          </div>
        </div>
      )}
    </div>
  );
};

export default App;